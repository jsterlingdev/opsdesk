import { loginSchema } from "@/lib/schemas";
import { createSupabaseServerClient, getStore } from "@/server/data";
import { audit } from "@/server/services/audit";
import { env } from "@/server/env";
import { HttpError, notFound } from "@/server/http/errors";
import { clientIp, enforceRateLimit, json, parseJson, route } from "@/server/http/handler";

export const POST = route(async (req) => {
  if (env.dataMode !== "supabase") throw notFound("Password login");
  enforceRateLimit("auth", `login:${clientIp(req)}`);
  const { email, password } = await parseJson(req, loginSchema);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  // Same message for unknown user and wrong password, to avoid account enumeration.
  if (error || !data.user) throw new HttpError(401, "unauthenticated", "Email or password is incorrect.");
  const store = await getStore();
  const profile = await store.profiles.get(data.user.id);
  if (profile) await audit({ store, actor: { id: profile.id, email: profile.email, name: profile.fullName, role: profile.role } }, "auth.login", "session", profile.id, { method: "password" });
  return json({ ok: true });
});
