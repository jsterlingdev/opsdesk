import { z } from "zod";
import { workflowToggleSchema } from "@/lib/schemas";
import { setWorkflowEnabled } from "@/server/automation/engine";
import { requirePermission } from "@/server/auth/session";
import { json, parseJson, route } from "@/server/http/handler";

export const PATCH = route<{ id: string }>(async (req, p) => {
  const { ctx } = await requirePermission("workflow.manage");
  const { enabled } = await parseJson(req, workflowToggleSchema);
  return json(await setWorkflowEnabled(ctx, z.uuid().parse(p.id), enabled));
});
