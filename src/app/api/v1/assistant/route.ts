import { assistantRequestSchema } from "@/lib/schemas";
import { askAssistant } from "@/server/ai/tasks";
import { requirePermission } from "@/server/auth/session";
import { notFound } from "@/server/http/errors";
import { enforceRateLimit, json, parseJson, route } from "@/server/http/handler";
import { audit } from "@/server/services/audit";

export const POST = route(async (req) => {
  const { ctx, user } = await requirePermission("ai.use");
  enforceRateLimit("ai", user.id);
  const body = await parseJson(req, assistantRequestSchema, 32 * 1024);
  const ticket = body.ticketId ? await ctx.store.tickets.get(body.ticketId) : null;
  if (body.ticketId && !ticket) throw notFound("Ticket");
  const diagnostic = body.diagnosticId ? await ctx.store.diagnostics.get(body.diagnosticId) : null;
  if (body.diagnosticId && !diagnostic) throw notFound("Diagnostic report");
  const workflows = await ctx.store.workflows.list({ where: { enabled: true } });

  const r = await askAssistant(ctx, {
    message: body.message,
    ticket,
    diagnostic,
    allowedWorkflows: workflows.map((w) => ({ key: w.key, name: w.name, description: w.description })),
  });
  await audit(ctx, "ai.assistant", "assistant", null, { ticketId: body.ticketId ?? null, diagnosticId: body.diagnosticId ?? null, provider: r.provider, injection: r.injectionSignals });
  const wfByKey = new Map(workflows.map((w) => [w.key, w]));
  return json({
    ...r.data,
    citations: r.citations,
    suggestedWorkflows: r.data.suggestedWorkflows.map((k) => ({ key: k, id: wfByKey.get(k)!.id, name: wfByKey.get(k)!.name, requiresApproval: wfByKey.get(k)!.requiresApproval })),
    injectionDetected: r.injectionSignals.length > 0,
    injectionSignals: r.injectionSignals,
    provider: r.provider,
    model: r.model,
    fallbackReason: r.fallbackReason ?? null,
  });
});
