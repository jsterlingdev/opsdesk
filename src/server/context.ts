import type { Role } from "@/lib/types";
import type { DataStore } from "./data/store";

export interface Actor {
  id: string | null;
  email: string;
  name: string;
  role: Role | "system";
}

export const SYSTEM_ACTOR: Actor = { id: null, email: "system@opsdesk", name: "Automation", role: "system" };

/** Everything a service needs: where data lives and who is acting. Passed explicitly so services stay testable. */
export interface ServiceContext {
  store: DataStore;
  actor: Actor;
  now?: () => Date;
  /** Incremented when automation writes data, so automation-created records cannot trigger endless chains. */
  eventDepth?: number;
}

export const nowOf = (ctx: ServiceContext) => (ctx.now ? ctx.now() : new Date());
