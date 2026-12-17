import { notificationsReadSchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { json, parseJson, route } from "@/server/http/handler";
import { markRead } from "@/server/services/notifications";

export const POST = route(async (req) => {
  const { ctx, user } = await requirePermission("ticket.read");
  const body = await parseJson(req, notificationsReadSchema);
  await markRead(ctx, user.id, "all" in body ? "all" : body.ids);
  return json({ ok: true });
});
