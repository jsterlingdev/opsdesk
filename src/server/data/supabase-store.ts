import type { SupabaseClient } from "@supabase/supabase-js";
import {
  NotFoundError,
  TABLE_NAMES,
  type DataStore,
  type NewRow,
  type Query,
  type Row,
  type Table,
  type Where,
} from "./store";

const toSnake = (k: string) => k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
const toCamel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

/** Converts top-level keys only; jsonb column contents keep their own shape. */
export function rowToDb(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (v !== undefined) out[toSnake(k)] = v;
  return out;
}

export function rowFromDb<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[toCamel(k)] = v;
  return out as T;
}

/** PostgREST `or` filters use commas and parentheses as syntax; strip them from user search terms. */
export function sanitizeSearchTerm(term: string): string {
  return term.replace(/[,()*%\\]/g, " ").trim().slice(0, 100);
}

// Minimal structural type for the PostgREST builder methods we use.
interface FilterBuilder {
  eq(column: string, value: unknown): FilterBuilder;
  in(column: string, values: readonly unknown[]): FilterBuilder;
  gte(column: string, value: unknown): FilterBuilder;
  lte(column: string, value: unknown): FilterBuilder;
  is(column: string, value: null): FilterBuilder;
  not(column: string, op: string, value: unknown): FilterBuilder;
  or(filters: string): FilterBuilder;
  order(column: string, opts: { ascending: boolean; nullsFirst?: boolean }): FilterBuilder;
  range(from: number, to: number): FilterBuilder;
}

function applyWhere<T>(builder: FilterBuilder, where: Where<T> | undefined): FilterBuilder {
  if (!where) return builder;
  let b = builder;
  for (const [key, filter] of Object.entries(where as Record<string, unknown>)) {
    if (filter === undefined) continue;
    const col = toSnake(key);
    if (filter !== null && typeof filter === "object" && !Array.isArray(filter)) {
      const f = filter as Record<string, unknown>;
      if ("in" in f) b = b.in(col, f.in as unknown[]);
      else if ("gte" in f) b = b.gte(col, f.gte);
      else if ("lte" in f) b = b.lte(col, f.lte);
      else if ("isNull" in f) b = f.isNull ? b.is(col, null) : b.not(col, "is", null);
    } else if (filter === null) {
      b = b.is(col, null);
    } else {
      b = b.eq(col, filter);
    }
  }
  return b;
}

function applySearch<T>(builder: FilterBuilder, search: Query<T>["search"]): FilterBuilder {
  if (!search) return builder;
  const term = sanitizeSearchTerm(search.term);
  if (!term) return builder;
  return builder.or(search.fields.map((f) => `${toSnake(f)}.ilike.%${term}%`).join(","));
}

async function unwrap<R>(p: PromiseLike<{ data: R | null; error: { message: string } | null }>): Promise<R> {
  const { data, error } = await p;
  if (error) throw new Error(`Database error: ${error.message}`);
  return data as R;
}

class SupabaseTable<T extends Row> implements Table<T> {
  constructor(
    private readonly client: SupabaseClient,
    private readonly table: string,
  ) {}

  private from() {
    return this.client.from(this.table);
  }

  async list(query?: Query<T>): Promise<T[]> {
    let b = this.from().select("*") as unknown as FilterBuilder;
    b = applyWhere(b, query?.where);
    b = applySearch(b, query?.search);
    for (const o of query?.orderBy ?? []) b = b.order(toSnake(o.field), { ascending: o.dir === "asc", nullsFirst: false });
    if (query?.limit !== undefined) {
      const from = query.offset ?? 0;
      b = b.range(from, from + query.limit - 1);
    }
    const rows = await unwrap<Record<string, unknown>[]>(b as unknown as PromiseLike<{ data: Record<string, unknown>[]; error: null }>);
    return rows.map((r) => rowFromDb<T>(r));
  }

  async count(query?: Omit<Query<T>, "orderBy" | "limit" | "offset">): Promise<number> {
    let b = this.from().select("id", { count: "exact", head: true }) as unknown as FilterBuilder;
    b = applyWhere(b, query?.where);
    b = applySearch(b, query?.search);
    const { count, error } = (await (b as unknown as PromiseLike<{ count: number | null; error: { message: string } | null }>));
    if (error) throw new Error(`Database error: ${error.message}`);
    return count ?? 0;
  }

  async get(id: string): Promise<T | null> {
    const row = await unwrap<Record<string, unknown> | null>(this.from().select("*").eq("id", id).maybeSingle());
    return row ? rowFromDb<T>(row) : null;
  }

  async findOne(where: Where<T>): Promise<T | null> {
    const b = applyWhere(this.from().select("*") as unknown as FilterBuilder, where);
    const rows = await unwrap<Record<string, unknown>[]>(
      (b as unknown as { limit(n: number): PromiseLike<{ data: Record<string, unknown>[]; error: null }> }).limit(1),
    );
    return rows[0] ? rowFromDb<T>(rows[0]) : null;
  }

  async insert(row: NewRow<T>): Promise<T> {
    const created = await unwrap<Record<string, unknown>>(
      this.from().insert(rowToDb(row as Record<string, unknown>)).select("*").single(),
    );
    return rowFromDb<T>(created);
  }

  async insertMany(rows: NewRow<T>[]): Promise<T[]> {
    if (!rows.length) return [];
    const created = await unwrap<Record<string, unknown>[]>(
      this.from().insert(rows.map((r) => rowToDb(r as Record<string, unknown>))).select("*"),
    );
    return created.map((r) => rowFromDb<T>(r));
  }

  async update(id: string, patch: Partial<Omit<T, "id">>): Promise<T> {
    const updated = await unwrap<Record<string, unknown> | null>(
      this.from().update(rowToDb(patch as Record<string, unknown>)).eq("id", id).select("*").maybeSingle(),
    );
    if (!updated) throw new NotFoundError(this.table, id);
    return rowFromDb<T>(updated);
  }

  async delete(id: string): Promise<void> {
    await unwrap(this.from().delete().eq("id", id));
  }

  async deleteWhere(where: Where<T>): Promise<void> {
    const b = applyWhere(this.from().delete() as unknown as FilterBuilder, where);
    await unwrap(b as unknown as PromiseLike<{ data: null; error: { message: string } | null }>);
  }
}

export function createSupabaseStore(client: SupabaseClient): DataStore {
  const t = <T extends Row>(k: keyof typeof TABLE_NAMES) => new SupabaseTable<T>(client, TABLE_NAMES[k]);
  return {
    kind: "supabase",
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
      const n = await unwrap<number>(client.rpc("next_ticket_number"));
      return n;
    },
  };
}
