import { z } from "zod";
import { retryRun } from "@/server/automation/engine";
import { requirePermission } from "@/server/auth/session";
import { json, route } from "@/server/http/handler";

export const POST = route<{ id: string }>(async (_req, p) => {
  const { ctx } = await requirePermission("workflow.run");
  return json({ run: await retryRun(ctx, z.uuid().parse(p.id)) }, { status: 201 });
});
