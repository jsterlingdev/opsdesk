import { z } from "zod";
import { workflowRunRequestSchema } from "@/lib/schemas";
import { requestRun } from "@/server/automation/engine";
import { requirePermission } from "@/server/auth/session";
import { notFound } from "@/server/http/errors";
import { enforceRateLimit, json, parseJson, route } from "@/server/http/handler";

export const POST = route<{ id: string }>(async (req, p) => {
  const { ctx, user } = await requirePermission("workflow.run");
  enforceRateLimit("write", user.id);
  const wf = await ctx.store.workflows.get(z.uuid().parse(p.id));
  if (!wf) throw notFound("Workflow");
  const body = await parseJson(req, workflowRunRequestSchema);
  const { run, preview } = await requestRun(ctx, wf, { dryRun: body.dryRun, input: body.input, trigger: "manual" });
  return json(body.dryRun ? { run, preview } : { run }, { status: body.dryRun ? 200 : 201 });
});
