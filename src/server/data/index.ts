import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/server/env";
import { createMemoryStore } from "./memory-store";
import { buildSeedData } from "./seed/seed";
import { createSupabaseStore } from "./supabase-store";
import type { DataStore } from "./store";

const globalForStore = globalThis as unknown as { __opsdeskMemoryStore?: DataStore };

export function getMemoryStore(): DataStore {
  globalForStore.__opsdeskMemoryStore ??= createMemoryStore(buildSeedData() as never);
  return globalForStore.__opsdeskMemoryStore;
}

export function resetMemoryStore(): DataStore {
  globalForStore.__opsdeskMemoryStore = createMemoryStore(buildSeedData() as never);
  return globalForStore.__opsdeskMemoryStore;
}

export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  const cookieStore = await cookies();
  return createServerClient(env.supabaseUrl!, env.supabaseAnonKey!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only. The proxy refreshes the session instead.
        }
      },
    },
  });
}

/** Request-scoped store. In Supabase mode it carries the signed-in user's JWT, so RLS applies. */
export async function getStore(): Promise<DataStore> {
  if (env.dataMode === "memory") return getMemoryStore();
  return createSupabaseStore(await createSupabaseServerClient());
}

/** Privileged store for system work with no user session (scheduled workflows). Never used for user requests. */
export function getSystemStore(): DataStore {
  if (env.dataMode === "memory") return getMemoryStore();
  const key = env.supabaseServiceRoleKey;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for scheduled automation in Supabase mode.");
  return createSupabaseStore(createClient(env.supabaseUrl!, key, { auth: { persistSession: false } }));
}

export type { DataStore } from "./store";
