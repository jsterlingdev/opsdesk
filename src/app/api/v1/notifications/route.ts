import { requirePermission } from "@/server/auth/session";
import { json, route } from "@/server/http/handler";
import { listNotifications } from "@/server/services/notifications";

export const GET = route(async () => {
  const { ctx, user } = await requirePermission("ticket.read");
  return json({ items: await listNotifications(ctx, user.id) });
});
