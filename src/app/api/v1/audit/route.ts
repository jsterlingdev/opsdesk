import { auditQuerySchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { json, parseQuery, route } from "@/server/http/handler";
import { listAudit } from "@/server/services/audit";

export const GET = route(async (req) => {
  const { ctx } = await requirePermission("audit.read");
  return json(await listAudit(ctx, parseQuery(req, auditQuerySchema)));
});
