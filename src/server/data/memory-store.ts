import { randomUUID } from "node:crypto";
import {
  NotFoundError,
  TABLE_NAMES,
  type DataStore,
  type FieldFilter,
  type NewRow,
  type Query,
  type Row,
  type Table,
  type Where,
} from "./store";

function matchesFilter(value: unknown, filter: FieldFilter<unknown>): boolean {
  if (filter !== null && typeof filter === "object" && !Array.isArray(filter)) {
    const f = filter as Record<string, unknown>;
    if ("in" in f) return (f.in as unknown[]).includes(value);
    if ("gte" in f) return value !== null && value !== undefined && (value as string | number) >= (f.gte as string | number);
    if ("lte" in f) return value !== null && value !== undefined && (value as string | number) <= (f.lte as string | number);
    if ("isNull" in f) return f.isNull ? value === null || value === undefined : value !== null && value !== undefined;
  }
  return value === filter;
}

export function matchesWhere<T>(row: T, where: Where<T> | undefined): boolean {
  if (!where) return true;
  for (const key of Object.keys(where) as (keyof T)[]) {
    const filter = where[key];
    if (filter === undefined) continue;
    if (!matchesFilter(row[key], filter as FieldFilter<unknown>)) return false;
  }
  return true;
}

function matchesSearch<T>(row: T, search: Query<T>["search"]): boolean {
  if (!search || !search.term.trim()) return true;
  const term = search.term.trim().toLowerCase();
  return search.fields.some((f) => {
    const v = row[f];
    if (typeof v === "string") return v.toLowerCase().includes(term);
    if (typeof v === "number") return String(v) === term;
    if (Array.isArray(v)) return v.some((x) => typeof x === "string" && x.toLowerCase().includes(term));
    return false;
  });
}

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  return (a as string | number) < (b as string | number) ? -1 : 1;
}

const clone = <T>(v: T): T => structuredClone(v);

export class MemoryTable<T extends Row> implements Table<T> {
  constructor(
    private readonly rows: T[],
    private readonly entity: string,
  ) {}

  private filtered(query?: Omit<Query<T>, "orderBy" | "limit" | "offset">): T[] {
    return this.rows.filter((r) => matchesWhere(r, query?.where) && matchesSearch(r, query?.search));
  }

  async list(query?: Query<T>): Promise<T[]> {
    let out = this.filtered(query);
    if (query?.orderBy?.length) {
      const order = query.orderBy;
      out = [...out].sort((a, b) => {
        for (const o of order) {
          const c = compare(a[o.field], b[o.field]);
          if (c !== 0) return o.dir === "asc" ? c : -c;
        }
        return 0;
      });
    }
    const offset = query?.offset ?? 0;
    const end = query?.limit !== undefined ? offset + query.limit : undefined;
    return clone(out.slice(offset, end));
  }

  async count(query?: Omit<Query<T>, "orderBy" | "limit" | "offset">): Promise<number> {
    return this.filtered(query).length;
  }

  async get(id: string): Promise<T | null> {
    const row = this.rows.find((r) => r.id === id);
    return row ? clone(row) : null;
  }

  async findOne(where: Where<T>): Promise<T | null> {
    const row = this.rows.find((r) => matchesWhere(r, where));
    return row ? clone(row) : null;
  }

  async insert(row: NewRow<T>): Promise<T> {
    const full = { ...clone(row), id: row.id ?? randomUUID() } as T;
    if (this.rows.some((r) => r.id === full.id)) throw new Error(`Duplicate id for ${this.entity}`);
    this.rows.push(full);
    return clone(full);
  }

  async insertMany(rows: NewRow<T>[]): Promise<T[]> {
    const out: T[] = [];
    for (const r of rows) out.push(await this.insert(r));
    return out;
  }

  async update(id: string, patch: Partial<Omit<T, "id">>): Promise<T> {
    const idx = this.rows.findIndex((r) => r.id === id);
    if (idx === -1) throw new NotFoundError(this.entity, id);
    const next = { ...this.rows[idx]!, ...clone(patch), id } as T;
    this.rows[idx] = next;
    return clone(next);
  }

  async delete(id: string): Promise<void> {
    const idx = this.rows.findIndex((r) => r.id === id);
    if (idx !== -1) this.rows.splice(idx, 1);
  }

  async deleteWhere(where: Where<T>): Promise<void> {
    for (let i = this.rows.length - 1; i >= 0; i--) {
      if (matchesWhere(this.rows[i]!, where)) this.rows.splice(i, 1);
    }
  }
}

type TableKey = keyof typeof TABLE_NAMES;
type MemoryData = { [K in TableKey]: Row[] };

export function createMemoryStore(data?: Partial<MemoryData>): DataStore {
  const d = {} as MemoryData;
  for (const k of Object.keys(TABLE_NAMES) as TableKey[]) d[k] = data?.[k] ?? [];
  const t = <T extends Row>(k: TableKey) => new MemoryTable<T>(d[k] as T[], TABLE_NAMES[k]);
  return {
    kind: "memory",
    profiles: t("profiles"),
    tickets: t("tickets"),
    ticketComments: t("ticketComments"),
    ticketEvents: t("ticketEvents"),
    ticketKbLinks: t("ticketKbLinks"),
    kbArticles: t("kbArticles"),
    assets: t("assets"),
    assetSoftware: t("assetSoftware"),
    maintenance: t("maintenance"),
    diagnostics: t("diagnostics"),
    alerts: t("alerts"),
    notifications: t("notifications"),
    auditLog: t("auditLog"),
    workflows: t("workflows"),
    workflowRuns: t("workflowRuns"),
    workflowRunLogs: t("workflowRunLogs"),
    async nextTicketNumber() {
      const rows = d.tickets as unknown as { number: number }[];
      return rows.reduce((max, r) => Math.max(max, r.number), 1000) + 1;
    },
  };
}
