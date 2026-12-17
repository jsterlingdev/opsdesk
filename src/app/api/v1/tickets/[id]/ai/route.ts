import { z } from "zod";
import { ticketAiTaskSchema } from "@/lib/schemas";
import { classifyTicket, draftReply, summarizeTicket, troubleshootTicket } from "@/server/ai/tasks";
import { requirePermission } from "@/server/auth/session";
import { enforceRateLimit, json, parseJson, route } from "@/server/http/handler";
import { audit } from "@/server/services/audit";
import { getTicketDetail, saveAiSummary, saveAiTriage } from "@/server/services/tickets";

export const POST = route<{ id: string }>(async (req, p) => {
  const { ctx, user } = await requirePermission("ai.use");
  enforceRateLimit("ai", user.id);
  const { task } = await parseJson(req, ticketAiTaskSchema);
  const { ticket, comments } = await getTicketDetail(ctx, z.uuid().parse(p.id));
  await audit(ctx, "ai.ticket", "ticket", ticket.id, { task });

  if (task === "classify") {
    const r = await classifyTicket(ticket);
    const triage = { ...r.data, provider: r.provider, createdAt: new Date().toISOString() };
    await saveAiTriage(ctx, ticket.id, triage);
    return json({ task, provider: r.provider, model: r.model, fallbackReason: r.fallbackReason, injectionSignals: r.injectionSignals, result: r.data });
  }
  if (task === "summarize") {
    const r = await summarizeTicket(ticket, comments);
    await saveAiSummary(ctx, ticket.id, r.data.summary);
    return json({ task, provider: r.provider, model: r.model, fallbackReason: r.fallbackReason, injectionSignals: r.injectionSignals, result: r.data });
  }
  if (task === "troubleshoot") {
    const r = await troubleshootTicket(ctx, ticket);
    return json({ task, provider: r.provider, model: r.model, fallbackReason: r.fallbackReason, injectionSignals: r.injectionSignals, result: { ...r.data, citations: r.citations } });
  }
  const r = await draftReply(ctx, ticket, comments, user.fullName);
  return json({ task, provider: r.provider, model: r.model, fallbackReason: r.fallbackReason, injectionSignals: r.injectionSignals, result: { ...r.data, citations: r.citations } });
});
