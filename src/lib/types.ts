export const ROLES = ["viewer", "technician", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const TICKET_STATUSES = ["new", "open", "in_progress", "pending", "resolved", "closed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ["low", "medium", "high", "critical"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_CATEGORIES = [
  "network",
  "account_access",
  "email_collaboration",
  "hardware",
  "software",
  "printing",
  "security",
  "other",
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const ASSET_TYPES = ["laptop", "desktop", "server", "printer", "network_device", "mobile"] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

export const ASSET_STATUSES = ["active", "in_repair", "in_storage", "retired"] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

export const ASSET_HEALTH = ["healthy", "warning", "critical", "unknown"] as const;
export type AssetHealth = (typeof ASSET_HEALTH)[number];

export const ALERT_SEVERITIES = ["info", "warning", "critical"] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const RUN_STATUSES = ["pending_approval", "running", "succeeded", "failed", "rejected", "cancelled"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const LOG_LEVELS = ["info", "warn", "error", "debug"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface Profile {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  title: string | null;
  createdAt: string;
}

export interface AiTriage {
  category: TicketCategory;
  priority: TicketPriority;
  confidence: number;
  rationale: string;
  provider: string;
  createdAt: string;
}

export interface Ticket {
  id: string;
  number: number;
  title: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  category: TicketCategory;
  requesterName: string;
  requesterEmail: string;
  assigneeId: string | null;
  assetId: string | null;
  slaDueAt: string;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  resolutionNotes: string | null;
  aiTriage: AiTriage | null;
  aiSummary: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TicketComment {
  id: string;
  ticketId: string;
  authorId: string | null;
  authorName: string;
  body: string;
  internal: boolean;
  createdAt: string;
}

export const TICKET_EVENT_TYPES = [
  "created",
  "status_changed",
  "priority_changed",
  "category_changed",
  "assigned",
  "commented",
  "kb_linked",
  "kb_unlinked",
  "ai_triaged",
  "automation",
  "escalated",
] as const;
export type TicketEventType = (typeof TICKET_EVENT_TYPES)[number];

export interface TicketEvent {
  id: string;
  ticketId: string;
  actorId: string | null;
  actorName: string;
  type: TicketEventType;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface TicketKbLink {
  id: string;
  ticketId: string;
  articleId: string;
  createdAt: string;
}

export interface KbArticle {
  id: string;
  slug: string;
  title: string;
  category: string;
  tags: string[];
  summary: string;
  body: string;
  authorId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Asset {
  id: string;
  name: string;
  type: AssetType;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  os: string | null;
  cpu: string | null;
  ramGb: number | null;
  storageGb: number | null;
  storageFreeGb: number | null;
  ownerName: string | null;
  ownerEmail: string | null;
  location: string | null;
  status: AssetStatus;
  health: AssetHealth;
  warrantyExpires: string | null;
  purchasedAt: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssetSoftware {
  id: string;
  assetId: string;
  name: string;
  version: string | null;
  publisher: string | null;
  createdAt: string;
}

export interface MaintenanceRecord {
  id: string;
  assetId: string;
  kind: string;
  notes: string;
  performedBy: string;
  performedAt: string;
  createdAt: string;
}

export interface DiagnosticFinding {
  code: string;
  severity: AlertSeverity;
  message: string;
}

export interface DiagnosticReport {
  id: string;
  assetId: string;
  hostname: string;
  collectedAt: string;
  healthScore: number;
  findings: DiagnosticFinding[];
  report: Record<string, unknown>;
  importedBy: string | null;
  createdAt: string;
}

export interface Alert {
  id: string;
  assetId: string;
  severity: AlertSeverity;
  kind: string;
  message: string;
  resolvedAt: string | null;
  createdAt: string;
}

export interface Notification {
  id: string;
  userId: string | null;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  readBy: string[];
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { field: string; op: ConditionOp; value?: unknown };

export const CONDITION_OPS = ["eq", "neq", "gt", "gte", "lt", "lte", "contains", "in", "exists", "matches"] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];

export type WorkflowTrigger =
  | { type: "manual" }
  | { type: "event"; event: AutomationEvent }
  | { type: "schedule"; schedule: { kind: "interval"; minutes: number } | { kind: "weekly"; dayOfWeek: number; hour: number } };

export const AUTOMATION_EVENTS = ["ticket.created", "ticket.updated", "diagnostic.imported", "asset.alert"] as const;
export type AutomationEvent = (typeof AUTOMATION_EVENTS)[number];

export interface WorkflowStep {
  key: string;
  name: string;
  action: string;
  params: Record<string, unknown>;
  when?: Condition;
  retries?: number;
  continueOnError?: boolean;
}

export interface WorkflowInputField {
  key: string;
  label: string;
  type: "text" | "email" | "date" | "select";
  required: boolean;
  options?: string[];
  placeholder?: string;
}

export interface Workflow {
  id: string;
  key: string;
  name: string;
  description: string;
  category: string;
  trigger: WorkflowTrigger;
  conditions: Condition | null;
  steps: WorkflowStep[];
  inputFields: WorkflowInputField[];
  requiresApproval: boolean;
  enabled: boolean;
  lastScheduledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowRun {
  id: string;
  workflowId: string;
  workflowKey: string;
  workflowName: string;
  status: RunStatus;
  dryRun: boolean;
  triggerType: WorkflowTrigger["type"];
  context: Record<string, unknown>;
  output: Record<string, unknown>;
  attempt: number;
  retryOf: string | null;
  requestedBy: string | null;
  requestedByName: string;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface WorkflowRunLog {
  id: string;
  runId: string;
  stepIndex: number;
  stepKey: string;
  level: LogLevel;
  message: string;
  simulated: boolean;
  data: Record<string, unknown>;
  createdAt: string;
}
