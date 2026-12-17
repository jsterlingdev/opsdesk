import { z } from "zod";
import { runRejectSchema } from "@/lib/schemas";
import { rejectRun } from "@/server/automation/engine";
import { requirePermission } from "@/server/auth/session";
import { json, parseJson, route } from "@/server/http/handler";

export const POST = route<{ id: string }>(async (req, p) => {
  const { ctx } = await requirePermission("run.approve");
  const { reason } = await parseJson(req, runRejectSchema);
  return json({ run: await rejectRun(ctx, z.uuid().parse(p.id), reason) });
});
