import { runScheduler } from "@/server/automation/engine";
import { actorFromProfile, getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/auth/permissions";
import { safeEqual } from "@/server/auth/token";
import { SYSTEM_ACTOR } from "@/server/context";
import { getStore, getSystemStore } from "@/server/data";
import { env } from "@/server/env";
import { HttpError } from "@/server/http/errors";
import { json, route } from "@/server/http/handler";

/** Called hourly by Vercel Cron (GET with Authorization: Bearer CRON_SECRET) or by an admin from the UI (POST). */
async function tick(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const secret = env.cronSecret;
  if (secret && safeEqual(auth, `Bearer ${secret}`)) {
    return json(await runScheduler({ store: getSystemStore(), actor: SYSTEM_ACTOR }));
  }
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "unauthenticated", "Sign in or provide the cron secret.");
  if (!can(user, "scheduler.run")) throw new HttpError(403, "forbidden", "Only admins can run the scheduler.");
  return json(await runScheduler({ store: await getStore(), actor: actorFromProfile(user) }));
}

export const GET = route(tick);
export const POST = route(tick);
