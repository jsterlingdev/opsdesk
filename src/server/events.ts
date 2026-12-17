import "server-only";
import type { AutomationEvent } from "@/lib/types";
import type { ServiceContext } from "./context";

export const MAX_EVENT_DEPTH = 1;

/**
 * Dispatches a domain event to the automation engine. Imported lazily to keep the dependency
 * one-way at module load (services → events → engine → services would otherwise be a cycle).
 * Automation failures never fail the originating write; they are recorded on the run instead.
 */
export async function emit(ctx: ServiceContext, event: AutomationEvent, payload: Record<string, unknown>): Promise<void> {
  if ((ctx.eventDepth ?? 0) > MAX_EVENT_DEPTH - 1) return;
  try {
    const { dispatchEvent } = await import("./automation/engine");
    await dispatchEvent(ctx, event, payload);
  } catch (err) {
    console.error(`[opsdesk] automation dispatch for ${event} failed`, err);
  }
}
