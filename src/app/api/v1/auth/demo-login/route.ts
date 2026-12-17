import { demoLoginSchema } from "@/lib/schemas";
import { actorFromProfile, startDemoSession } from "@/server/auth/session";
import { audit } from "@/server/services/audit";
import { DEMO_USERS } from "@/server/data/seed/seed";
import { env } from "@/server/env";
import { notFound } from "@/server/http/errors";
import { clientIp, enforceRateLimit, json, parseJson, route } from "@/server/http/handler";
import { getStore } from "@/server/data";

export const POST = route(async (req) => {
  if (env.dataMode !== "memory") throw notFound("Demo login");
  enforceRateLimit("auth", `demo:${clientIp(req)}`);
  const { account } = await parseJson(req, demoLoginSchema);
  const store = await getStore();
  const profile = await store.profiles.get(DEMO_USERS[account]);
  if (!profile) throw notFound("Demo account");
  await startDemoSession(profile.id);
  await audit({ store, actor: actorFromProfile(profile) }, "auth.login", "session", profile.id, { method: "demo" });
  return json({ user: { id: profile.id, name: profile.fullName, role: profile.role } });
});
