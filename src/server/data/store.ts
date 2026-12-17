import type {
  Alert,
  Asset,
  AssetSoftware,
  AuditEntry,
  DiagnosticReport,
  KbArticle,
  MaintenanceRecord,
  Notification,
  Profile,
  Ticket,
  TicketComment,
  TicketEvent,
  TicketKbLink,
  Workflow,
  WorkflowRun,
  WorkflowRunLog,
} from "@/lib/types";

export type Row = { id: string };

export type FieldFilter<V> = V | { in: readonly V[] } | { gte: V } | { lte: V } | { isNull: boolean };
export type Where<T> = { [K in keyof T]?: FieldFilter<T[K]> };

export interface Query<T> {
  where?: Where<T>;
  /** Case-insensitive substring match against any of the listed string fields. */
  search?: { term: string; fields: (keyof T & string)[] };
  orderBy?: { field: keyof T & string; dir: "asc" | "desc" }[];
  limit?: number;
  offset?: number;
}

export type NewRow<T extends Row> = Omit<T, "id"> & { id?: string };

export interface Table<T extends Row> {
  list(query?: Query<T>): Promise<T[]>;
  count(query?: Omit<Query<T>, "orderBy" | "limit" | "offset">): Promise<number>;
  get(id: string): Promise<T | null>;
  findOne(where: Where<T>): Promise<T | null>;
  insert(row: NewRow<T>): Promise<T>;
  insertMany(rows: NewRow<T>[]): Promise<T[]>;
  update(id: string, patch: Partial<Omit<T, "id">>): Promise<T>;
  delete(id: string): Promise<void>;
  deleteWhere(where: Where<T>): Promise<void>;
}

export interface DataStore {
  readonly kind: "memory" | "supabase";
  profiles: Table<Profile>;
  tickets: Table<Ticket>;
  ticketComments: Table<TicketComment>;
  ticketEvents: Table<TicketEvent>;
  ticketKbLinks: Table<TicketKbLink>;
  kbArticles: Table<KbArticle>;
  assets: Table<Asset>;
  assetSoftware: Table<AssetSoftware>;
  maintenance: Table<MaintenanceRecord>;
  diagnostics: Table<DiagnosticReport>;
  alerts: Table<Alert>;
  notifications: Table<Notification>;
  auditLog: Table<AuditEntry>;
  workflows: Table<Workflow>;
  workflowRuns: Table<WorkflowRun>;
  workflowRunLogs: Table<WorkflowRunLog>;
  nextTicketNumber(): Promise<number>;
}

export const TABLE_NAMES: Record<Exclude<keyof DataStore, "kind" | "nextTicketNumber">, string> = {
  profiles: "profiles",
  tickets: "tickets",
  ticketComments: "ticket_comments",
  ticketEvents: "ticket_events",
  ticketKbLinks: "ticket_kb_links",
  kbArticles: "kb_articles",
  assets: "assets",
  assetSoftware: "asset_software",
  maintenance: "maintenance_records",
  diagnostics: "diagnostic_reports",
  alerts: "alerts",
  notifications: "notifications",
  auditLog: "audit_log",
  workflows: "workflows",
  workflowRuns: "workflow_runs",
  workflowRunLogs: "workflow_run_logs",
};

export class NotFoundError extends Error {
  constructor(entity: string, id: string) {
    super(`${entity} ${id} not found`);
    this.name = "NotFoundError";
  }
}
