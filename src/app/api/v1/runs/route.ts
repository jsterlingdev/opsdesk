import { runQuerySchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { json, parseQuery, route } from "@/server/http/handler";

export const GET = route(async (req) => {
  const { ctx } = await requirePermission("workflow.read");
  const q = parseQuery(req, runQuerySchema);
  const items = await ctx.store.workflowRuns.list({
    where: { ...(q.workflowId ? { workflowId: q.workflowId } : {}), ...(q.status ? { status: q.status } : {}) },
    orderBy: [{ field: "createdAt", dir: "desc" }],
    limit: 200,
  });
  return json({ items });
});
