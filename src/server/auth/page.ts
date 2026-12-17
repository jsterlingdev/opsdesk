import "server-only";
import { redirect } from "next/navigation";
import type { Profile } from "@/lib/types";
import type { ServiceContext } from "@/server/context";
import { getStore } from "@/server/data";
import { can, type Permission } from "./permissions";
import { actorFromProfile, getCurrentUser } from "./session";

export interface PageSession {
  user: Profile;
  ctx: ServiceContext;
  can: (p: Permission) => boolean;
}

/** For server components: redirects to /login when signed out. Pages check finer permissions with `can`. */
export async function requirePageUser(): Promise<PageSession> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return { user, ctx: { store: await getStore(), actor: actorFromProfile(user) }, can: (p) => can(user, p) };
}
