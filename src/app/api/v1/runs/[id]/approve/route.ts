import { z } from "zod";
import { approveRun } from "@/server/automation/engine";
import { requirePermission } from "@/server/auth/session";
import { json, route } from "@/server/http/handler";

export const POST = route<{ id: string }>(async (_req, p) => {
  const { ctx } = await requirePermission("run.approve");
  return json({ run: await approveRun(ctx, z.uuid().parse(p.id)) });
});
