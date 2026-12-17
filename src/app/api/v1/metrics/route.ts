import { requirePermission } from "@/server/auth/session";
import { json, route } from "@/server/http/handler";
import { getDashboardMetrics } from "@/server/services/metrics";

export const GET = route(async () => {
  const { ctx } = await requirePermission("ticket.read");
  return json(await getDashboardMetrics(ctx));
});
