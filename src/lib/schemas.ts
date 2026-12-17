import { z } from "zod";
import {
  ASSET_HEALTH,
  ASSET_STATUSES,
  ASSET_TYPES,
  RUN_STATUSES,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
} from "./types";

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);
const csvOrArray = <T extends z.ZodType>(item: T) =>
  z.preprocess((v) => (typeof v === "string" ? v.split(",").filter(Boolean) : v), z.array(item)).optional();

export const ticketCreateSchema = z.object({
  title: trimmed(5, 160),
  description: trimmed(10, 5000),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  category: z.enum(TICKET_CATEGORIES).optional(),
  requesterName: trimmed(2, 120),
  requesterEmail: z.email().max(200),
  assetId: z.uuid().nullish(),
  assigneeId: z.uuid().nullish(),
});
export type TicketCreateInput = z.infer<typeof ticketCreateSchema>;

export const ticketUpdateSchema = z
  .object({
    title: trimmed(5, 160),
    description: trimmed(10, 5000),
    status: z.enum(TICKET_STATUSES),
    priority: z.enum(TICKET_PRIORITIES),
    category: z.enum(TICKET_CATEGORIES),
    assigneeId: z.uuid().nullable(),
    assetId: z.uuid().nullable(),
    resolutionNotes: trimmed(5, 5000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Provide at least one field to update." });
export type TicketUpdateInput = z.infer<typeof ticketUpdateSchema>;

export const commentSchema = z.object({
  body: trimmed(1, 5000),
  internal: z.boolean().default(false),
});

export const ticketQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: csvOrArray(z.enum([...TICKET_STATUSES, "open_all"] as const)),
  priority: csvOrArray(z.enum(TICKET_PRIORITIES)),
  category: csvOrArray(z.enum(TICKET_CATEGORIES)),
  assignee: z.union([z.literal("me"), z.literal("unassigned"), z.uuid()]).optional(),
  sla: z.enum(["breached", "at_risk", "on_track"]).optional(),
  sort: z.enum(["created_desc", "created_asc", "priority", "sla", "updated_desc"]).default("created_desc"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(25),
});
export type TicketQuery = z.infer<typeof ticketQuerySchema>;

export const duplicateCheckSchema = z.object({
  title: z.string().trim().max(160).default(""),
  description: z.string().trim().max(5000).default(""),
  excludeId: z.uuid().optional(),
});

export const ticketAiTaskSchema = z.object({
  task: z.enum(["classify", "summarize", "troubleshoot", "draft_reply"]),
});

export const kbLinkSchema = z.object({ articleId: z.uuid() });

export const kbArticleSchema = z.object({
  title: trimmed(5, 160),
  category: trimmed(2, 60),
  tags: z.array(trimmed(1, 40)).max(15).default([]),
  summary: trimmed(10, 400),
  body: trimmed(20, 50_000),
});
export const kbArticleUpdateSchema = kbArticleSchema.partial();

export const kbQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  category: z.string().trim().max(60).optional(),
  tag: z.string().trim().max(40).optional(),
});

const nullableNumber = z.number().min(0).max(1_000_000).nullable();
export const assetSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(63)
    .regex(/^[A-Za-z0-9][A-Za-z0-9-_.]*$/, "Use letters, numbers, dashes, dots or underscores."),
  type: z.enum(ASSET_TYPES),
  manufacturer: z.string().trim().max(80).nullable().default(null),
  model: z.string().trim().max(120).nullable().default(null),
  serialNumber: z.string().trim().max(80).nullable().default(null),
  os: z.string().trim().max(120).nullable().default(null),
  cpu: z.string().trim().max(160).nullable().default(null),
  ramGb: nullableNumber.default(null),
  storageGb: nullableNumber.default(null),
  storageFreeGb: nullableNumber.default(null),
  ownerName: z.string().trim().max(120).nullable().default(null),
  ownerEmail: z.email().max(200).nullable().default(null),
  location: z.string().trim().max(120).nullable().default(null),
  status: z.enum(ASSET_STATUSES).default("active"),
  health: z.enum(ASSET_HEALTH).default("unknown"),
  warrantyExpires: z.iso.date().nullable().default(null),
  purchasedAt: z.iso.date().nullable().default(null),
});
export type AssetInput = z.infer<typeof assetSchema>;
export const assetUpdateSchema = assetSchema.partial();

export const assetQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  type: z.enum(ASSET_TYPES).optional(),
  health: z.enum(ASSET_HEALTH).optional(),
  status: z.enum(ASSET_STATUSES).optional(),
});

export const maintenanceSchema = z.object({
  kind: trimmed(2, 80),
  notes: trimmed(2, 2000),
  performedAt: z.iso.datetime({ offset: true }).or(z.iso.date()),
});

export const workflowRunRequestSchema = z.object({
  dryRun: z.boolean(),
  input: z.record(z.string().max(60), z.string().max(500)).default({}),
});

export const workflowToggleSchema = z.object({ enabled: z.boolean() });
export const runRejectSchema = z.object({ reason: trimmed(3, 500) });
export const runQuerySchema = z.object({
  workflowId: z.uuid().optional(),
  status: z.enum(RUN_STATUSES).optional(),
});

export const assistantRequestSchema = z.object({
  message: trimmed(2, 4000),
  ticketId: z.uuid().optional(),
  diagnosticId: z.uuid().optional(),
});

export const notificationsReadSchema = z.union([
  z.object({ all: z.literal(true) }),
  z.object({ ids: z.array(z.uuid()).min(1).max(200) }),
]);

export const auditQuerySchema = z.object({
  action: z.string().trim().max(60).optional(),
  entityType: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const loginSchema = z.object({ email: z.email(), password: z.string().min(1).max(200) });
export const demoLoginSchema = z.object({ account: z.enum(["admin", "technician", "viewer"]) });
