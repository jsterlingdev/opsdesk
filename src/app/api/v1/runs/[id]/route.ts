import { z } from "zod";
import { requirePermission } from "@/server/auth/session";
import { notFound } from "@/server/http/errors";
import { json, route } from "@/server/http/handler";

export const GET = route<{ id: string }>(async (_req, p) => {
  const { ctx } = await requirePermission("workflow.read");
  const run = await ctx.store.workflowRuns.get(z.uuid().parse(p.id));
  if (!run) throw notFound("Run");
  const logs = await ctx.store.workflowRunLogs.list({ where: { runId: run.id }, orderBy: [{ field: "createdAt", dir: "asc" }] });
  return json({ run, logs });
});
