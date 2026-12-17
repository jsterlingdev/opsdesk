import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import type { Profile } from "@/lib/types";
import { createSupabaseServerClient, getStore } from "@/server/data";
import { env } from "@/server/env";
import type { Actor, ServiceContext } from "@/server/context";
import { HttpError } from "@/server/http/errors";
import { can, type Permission } from "./permissions";
import { createSessionToken, verifySessionToken } from "./token";

export const SESSION_COOKIE = "opsdesk_session";
const SESSION_TTL_SECONDS = 60 * 60 * 8;

export const getCurrentUser = cache(async (): Promise<Profile | null> => {
  const store = await getStore();
  if (env.dataMode === "memory") {
    const jar = await cookies();
    const payload = verifySessionToken(jar.get(SESSION_COOKIE)?.value, env.sessionSecret);
    if (!payload) return null;
    return store.profiles.get(payload.uid);
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return store.profiles.get(data.user.id);
});

export async function startDemoSession(profileId: string): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, createSessionToken(profileId, env.sessionSecret, SESSION_TTL_SECONDS), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  if (env.dataMode === "supabase") {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  }
}

export function actorFromProfile(p: Profile): Actor {
  return { id: p.id, email: p.email, name: p.fullName, role: p.role };
}

/** For route handlers: resolves the user, enforces the permission, and returns a service context. */
export async function requirePermission(permission: Permission): Promise<{ user: Profile; ctx: ServiceContext }> {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "unauthenticated", "Sign in required.");
  if (!can(user, permission)) throw new HttpError(403, "forbidden", "You do not have permission to perform this action.");
  return { user, ctx: { store: await getStore(), actor: actorFromProfile(user) } };
}
