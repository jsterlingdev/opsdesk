import { requirePermission } from "@/server/auth/session";
import { resetMemoryStore } from "@/server/data";
import { env } from "@/server/env";
import { notFound } from "@/server/http/errors";
import { json, route } from "@/server/http/handler";
import { audit } from "@/server/services/audit";

export const POST = route(async () => {
  if (env.dataMode !== "memory") throw notFound("Demo reset");
  const { ctx } = await requirePermission("demo.reset");
  const store = resetMemoryStore();
  // Recorded in the fresh store so the reset itself is visible afterwards.
  await audit({ store, actor: ctx.actor }, "demo.reset", "system", null);
  return json({ ok: true });
});
