import { requirePermission } from "@/server/auth/session";
import { json, route } from "@/server/http/handler";

export const GET = route(async () => {
  const { ctx } = await requirePermission("workflow.read");
  const workflows = await ctx.store.workflows.list({ orderBy: [{ field: "name", dir: "asc" }] });
  return json({ items: workflows });
});
