import "server-only";
import type { TicketCreateInput, TicketQuery, TicketUpdateInput } from "@/lib/schemas";
import { OPEN_STATUSES, isOpenStatus } from "@/lib/labels";
import { computeSlaDue, slaState } from "@/lib/sla";
import type { Ticket, TicketEvent, TicketPriority, TicketStatus } from "@/lib/types";
import { nowOf, type ServiceContext } from "@/server/context";
import { conflict, HttpError, notFound } from "@/server/http/errors";
import { emit } from "@/server/events";
import { buildIdf, cosineSimilarity } from "@/server/text/similarity";
import { audit } from "./audit";

const PRIORITY_RANK: Record<TicketPriority, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/** Allowed status transitions. Anything not listed is rejected so the timeline stays meaningful. */
const TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  new: ["open", "in_progress", "pending", "resolved", "closed"],
  open: ["in_progress", "pending", "resolved", "closed"],
  in_progress: ["open", "pending", "resolved"],
  pending: ["open", "in_progress", "resolved"],
  resolved: ["open", "closed"],
  closed: ["open"],
};

export function canTransition(from: TicketStatus, to: TicketStatus): boolean {
  return from === to || TRANSITIONS[from].includes(to);
}

async function addEvent(ctx: ServiceContext, ticketId: string, type: TicketEvent["type"], data: Record<string, unknown>) {
  await ctx.store.ticketEvents.insert({
    ticketId,
    actorId: ctx.actor.id,
    actorName: ctx.actor.name,
    type,
    data,
    createdAt: nowOf(ctx).toISOString(),
  });
}

export async function listTickets(ctx: ServiceContext, q: TicketQuery, currentUserId?: string) {
  const statuses = q.status?.flatMap((s) => (s === "open_all" ? [...OPEN_STATUSES] : [s])) as TicketStatus[] | undefined;
  const where: Parameters<typeof ctx.store.tickets.list>[0] = {
    where: {
      ...(statuses?.length ? { status: { in: statuses } } : {}),
      ...(q.priority?.length ? { priority: { in: q.priority } } : {}),
      ...(q.category?.length ? { category: { in: q.category } } : {}),
      ...(q.assignee === "unassigned"
        ? { assigneeId: { isNull: true } }
        : q.assignee === "me"
          ? { assigneeId: currentUserId ?? "__none__" }
          : q.assignee
            ? { assigneeId: q.assignee }
            : {}),
    },
    search: q.q ? { term: q.q, fields: ["title", "description", "requesterName", "requesterEmail"] } : undefined,
  };

  // SLA filtering and priority/SLA sorting depend on computed values, so they run in the service.
  const needsComputed = Boolean(q.sla) || q.sort === "priority" || q.sort === "sla";
  const now = nowOf(ctx);
  if (needsComputed) {
    let rows = await ctx.store.tickets.list({ ...where, limit: 5000 });
    if (q.sla) rows = rows.filter((t) => isOpenStatus(t.status) && slaState(t, now) === q.sla);
    if (q.sort === "priority") rows.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || b.createdAt.localeCompare(a.createdAt));
    if (q.sort === "sla") rows.sort((a, b) => a.slaDueAt.localeCompare(b.slaDueAt));
    const start = (q.page - 1) * q.pageSize;
    return { items: rows.slice(start, start + q.pageSize), total: rows.length, page: q.page, pageSize: q.pageSize };
  }

  const orderBy =
    q.sort === "created_asc"
      ? [{ field: "createdAt" as const, dir: "asc" as const }]
      : q.sort === "updated_desc"
        ? [{ field: "updatedAt" as const, dir: "desc" as const }]
        : [{ field: "createdAt" as const, dir: "desc" as const }];
  const [items, total] = await Promise.all([
    ctx.store.tickets.list({ ...where, orderBy, limit: q.pageSize, offset: (q.page - 1) * q.pageSize }),
    ctx.store.tickets.count(where),
  ]);
  return { items, total, page: q.page, pageSize: q.pageSize };
}

export async function getTicketDetail(ctx: ServiceContext, id: string) {
  const ticket = await ctx.store.tickets.get(id);
  if (!ticket) throw notFound("Ticket");
  const [comments, events, links, asset] = await Promise.all([
    ctx.store.ticketComments.list({ where: { ticketId: id }, orderBy: [{ field: "createdAt", dir: "asc" }] }),
    ctx.store.ticketEvents.list({ where: { ticketId: id }, orderBy: [{ field: "createdAt", dir: "asc" }] }),
    ctx.store.ticketKbLinks.list({ where: { ticketId: id } }),
    ticket.assetId ? ctx.store.assets.get(ticket.assetId) : Promise.resolve(null),
  ]);
  const articles = links.length ? await ctx.store.kbArticles.list({ where: { id: { in: links.map((l) => l.articleId) } } }) : [];
  return { ticket, comments, events, articles, asset };
}

export interface CreateTicketOptions {
  /** Classify with the AI gateway when category or priority is not supplied. */
  triage?: boolean;
}

export async function createTicket(ctx: ServiceContext, input: TicketCreateInput, opts: CreateTicketOptions = { triage: true }): Promise<Ticket> {
  const now = nowOf(ctx);
  let category = input.category;
  let priority = input.priority;
  let aiTriage: Ticket["aiTriage"] = null;

  if (opts.triage && (!category || !priority)) {
    const { classifyTicket } = await import("@/server/ai/tasks");
    const result = await classifyTicket({ title: input.title, description: input.description });
    aiTriage = { ...result.data, provider: result.provider, createdAt: now.toISOString() };
    category ??= result.data.category;
    priority ??= result.data.priority;
  }
  category ??= "other";
  priority ??= "medium";

  if (input.assetId && !(await ctx.store.assets.get(input.assetId))) throw new HttpError(400, "validation_error", "Linked asset does not exist.");
  if (input.assigneeId && !(await ctx.store.profiles.get(input.assigneeId))) throw new HttpError(400, "validation_error", "Assignee does not exist.");

  const ticket = await ctx.store.tickets.insert({
    number: await ctx.store.nextTicketNumber(),
    title: input.title,
    description: input.description,
    status: input.assigneeId ? "open" : "new",
    priority,
    category,
    requesterName: input.requesterName,
    requesterEmail: input.requesterEmail.toLowerCase(),
    assigneeId: input.assigneeId ?? null,
    assetId: input.assetId ?? null,
    slaDueAt: computeSlaDue(now, priority),
    firstResponseAt: null,
    resolvedAt: null,
    resolutionNotes: null,
    aiTriage,
    aiSummary: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  });
  await addEvent(ctx, ticket.id, "created", { priority, category, source: ctx.actor.role === "system" ? "automation" : "manual" });
  if (aiTriage) await addEvent(ctx, ticket.id, "ai_triaged", { category: aiTriage.category, priority: aiTriage.priority, confidence: aiTriage.confidence });
  await audit(ctx, "ticket.create", "ticket", ticket.id, { number: ticket.number });
  await emit(ctx, "ticket.created", { ticket });
  return (await ctx.store.tickets.get(ticket.id)) ?? ticket;
}

export async function updateTicket(ctx: ServiceContext, id: string, patch: TicketUpdateInput): Promise<Ticket> {
  const current = await ctx.store.tickets.get(id);
  if (!current) throw notFound("Ticket");
  const now = nowOf(ctx);
  const next: Partial<Ticket> = { updatedAt: now.toISOString() };
  const events: Array<[TicketEvent["type"], Record<string, unknown>]> = [];

  if (patch.title && patch.title !== current.title) next.title = patch.title;
  if (patch.description && patch.description !== current.description) next.description = patch.description;
  if (patch.assetId !== undefined && patch.assetId !== current.assetId) {
    if (patch.assetId && !(await ctx.store.assets.get(patch.assetId))) throw new HttpError(400, "validation_error", "Linked asset does not exist.");
    next.assetId = patch.assetId;
  }
  if (patch.category && patch.category !== current.category) {
    next.category = patch.category;
    events.push(["category_changed", { from: current.category, to: patch.category }]);
  }
  if (patch.priority && patch.priority !== current.priority) {
    next.priority = patch.priority;
    // SLA clock is measured from creation; changing priority moves the target.
    next.slaDueAt = computeSlaDue(current.createdAt, patch.priority);
    events.push(["priority_changed", { from: current.priority, to: patch.priority }]);
  }
  if (patch.assigneeId !== undefined && patch.assigneeId !== current.assigneeId) {
    let assigneeName: string | null = null;
    if (patch.assigneeId) {
      const p = await ctx.store.profiles.get(patch.assigneeId);
      if (!p) throw new HttpError(400, "validation_error", "Assignee does not exist.");
      if (p.role === "viewer") throw new HttpError(400, "validation_error", "Viewers cannot be assigned tickets.");
      assigneeName = p.fullName;
    }
    next.assigneeId = patch.assigneeId;
    events.push(["assigned", { assigneeId: patch.assigneeId, assigneeName }]);
    if (current.status === "new" && !patch.status) {
      next.status = "open";
      events.push(["status_changed", { from: "new", to: "open" }]);
    }
  }
  if (patch.resolutionNotes) next.resolutionNotes = patch.resolutionNotes;
  if (patch.status && patch.status !== current.status) {
    if (!canTransition(current.status, patch.status)) throw conflict(`Cannot move a ticket from ${current.status} to ${patch.status}.`);
    const resolving = patch.status === "resolved" || patch.status === "closed";
    if (resolving && !(patch.resolutionNotes ?? current.resolutionNotes)) {
      throw new HttpError(400, "validation_error", "Resolution notes are required to resolve a ticket.", {
        issues: [{ path: "resolutionNotes", message: "Required when resolving." }],
      });
    }
    next.status = patch.status;
    if (resolving && !current.resolvedAt) next.resolvedAt = now.toISOString();
    if (!resolving) next.resolvedAt = null;
    if (!current.firstResponseAt && patch.status !== "new") next.firstResponseAt = now.toISOString();
    events.push(["status_changed", { from: current.status, to: patch.status }]);
  }

  const updated = await ctx.store.tickets.update(id, next);
  for (const [type, data] of events) await addEvent(ctx, id, type, data);
  await audit(ctx, "ticket.update", "ticket", id, { fields: Object.keys(patch) });
  if (events.length) await emit(ctx, "ticket.updated", { ticket: updated, changes: Object.keys(patch) });
  return updated;
}

export async function addComment(ctx: ServiceContext, ticketId: string, input: { body: string; internal: boolean }) {
  const ticket = await ctx.store.tickets.get(ticketId);
  if (!ticket) throw notFound("Ticket");
  const now = nowOf(ctx).toISOString();
  const comment = await ctx.store.ticketComments.insert({
    ticketId,
    authorId: ctx.actor.id,
    authorName: ctx.actor.name,
    body: input.body,
    internal: input.internal,
    createdAt: now,
  });
  const patch: Partial<Ticket> = { updatedAt: now };
  if (!input.internal && !ticket.firstResponseAt) patch.firstResponseAt = now;
  await ctx.store.tickets.update(ticketId, patch);
  await addEvent(ctx, ticketId, "commented", { internal: input.internal, commentId: comment.id });
  await audit(ctx, "ticket.comment", "ticket", ticketId, { internal: input.internal });
  return comment;
}

export async function recordAutomationEvent(ctx: ServiceContext, ticketId: string, data: Record<string, unknown>) {
  await addEvent(ctx, ticketId, "automation", data);
}

export async function linkArticle(ctx: ServiceContext, ticketId: string, articleId: string) {
  const [ticket, article] = await Promise.all([ctx.store.tickets.get(ticketId), ctx.store.kbArticles.get(articleId)]);
  if (!ticket) throw notFound("Ticket");
  if (!article) throw notFound("Article");
  const existing = await ctx.store.ticketKbLinks.findOne({ ticketId, articleId });
  if (existing) return existing;
  const link = await ctx.store.ticketKbLinks.insert({ ticketId, articleId, createdAt: nowOf(ctx).toISOString() });
  await addEvent(ctx, ticketId, "kb_linked", { articleId, title: article.title });
  await audit(ctx, "ticket.kb_link", "ticket", ticketId, { articleId });
  return link;
}

export async function unlinkArticle(ctx: ServiceContext, ticketId: string, articleId: string) {
  const existing = await ctx.store.ticketKbLinks.findOne({ ticketId, articleId });
  if (!existing) throw notFound("Link");
  await ctx.store.ticketKbLinks.delete(existing.id);
  await addEvent(ctx, ticketId, "kb_unlinked", { articleId });
  await audit(ctx, "ticket.kb_unlink", "ticket", ticketId, { articleId });
}

export const DUPLICATE_THRESHOLD = 0.42;

/** Similar open tickets from the last 14 days, scored by IDF-weighted cosine similarity of title + description. */
export async function findDuplicates(ctx: ServiceContext, input: { title: string; description: string; excludeId?: string }) {
  const text = `${input.title} ${input.title} ${input.description}`;
  if (text.trim().length < 8) return [];
  const since = new Date(nowOf(ctx).getTime() - 14 * 86_400_000).toISOString();
  const recent = await ctx.store.tickets.list({ where: { createdAt: { gte: since } }, limit: 2000 });
  const pool = recent.filter((t) => t.id !== input.excludeId && isOpenStatus(t.status));
  const idf = buildIdf(recent.map((t) => `${t.title} ${t.description}`));
  return pool
    .map((t) => ({ ticket: t, score: cosineSimilarity(text, `${t.title} ${t.title} ${t.description}`, idf) }))
    .filter((c) => c.score >= DUPLICATE_THRESHOLD)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

export async function saveAiTriage(ctx: ServiceContext, id: string, triage: NonNullable<Ticket["aiTriage"]>) {
  await ctx.store.tickets.update(id, { aiTriage: triage });
  await addEvent(ctx, id, "ai_triaged", { category: triage.category, priority: triage.priority, confidence: triage.confidence });
}

export async function saveAiSummary(ctx: ServiceContext, id: string, summary: string) {
  await ctx.store.tickets.update(id, { aiSummary: summary });
}

export async function escalateTicket(ctx: ServiceContext, t: Ticket, reason: string): Promise<boolean> {
  const order: TicketPriority[] = ["low", "medium", "high", "critical"];
  const idx = order.indexOf(t.priority);
  const nextPriority = order[Math.min(idx + 1, order.length - 1)]!;
  const now = nowOf(ctx).toISOString();
  if (nextPriority !== t.priority) {
    // Escalation raises urgency but keeps the original SLA target, so breached tickets stay breached in reporting.
    await ctx.store.tickets.update(t.id, { priority: nextPriority, updatedAt: now });
    await addEvent(ctx, t.id, "escalated", { from: t.priority, to: nextPriority, reason });
  } else {
    await addEvent(ctx, t.id, "escalated", { from: t.priority, to: t.priority, reason });
  }
  await ctx.store.ticketComments.insert({ ticketId: t.id, authorId: null, authorName: "Automation", body: `Escalated: ${reason}`, internal: true, createdAt: now });
  return nextPriority !== t.priority;
}
