import { actorFromProfile, endSession, getCurrentUser } from "@/server/auth/session";
import { getStore } from "@/server/data";
import { json, route } from "@/server/http/handler";
import { audit } from "@/server/services/audit";

export const POST = route(async () => {
  const user = await getCurrentUser();
  if (user) await audit({ store: await getStore(), actor: actorFromProfile(user) }, "auth.logout", "session", user.id);
  await endSession();
  return json({ ok: true });
});
