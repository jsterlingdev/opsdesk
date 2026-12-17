import type { Profile } from "@/lib/types";
import type { Actor, ServiceContext } from "@/server/context";
import { createMemoryStore } from "@/server/data/memory-store";
import { buildSeedData, DEMO_USERS } from "@/server/data/seed/seed";
import type { DataStore } from "@/server/data/store";

export const FIXED_NOW = new Date("2026-12-15T12:00:00.000Z");

export function seededStore(now = FIXED_NOW): DataStore {
  return createMemoryStore(buildSeedData(now) as never);
}

export async function actorFor(store: DataStore, who: keyof typeof DEMO_USERS): Promise<{ profile: Profile; actor: Actor }> {
  const profile = (await store.profiles.get(DEMO_USERS[who]))!;
  return { profile, actor: { id: profile.id, email: profile.email, name: profile.fullName, role: profile.role } };
}

export async function ctxFor(store: DataStore, who: keyof typeof DEMO_USERS, now = FIXED_NOW): Promise<ServiceContext> {
  const { actor } = await actorFor(store, who);
  return { store, actor, now: () => now };
}

export function emptyCtx(now = FIXED_NOW): ServiceContext {
  return { store: createMemoryStore(), actor: { id: null, email: "test@opsdesk", name: "Test", role: "system" }, now: () => now };
}
