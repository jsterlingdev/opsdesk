import type { Ticket, TicketPriority } from "./types";

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

export const SLA_POLICY: Record<TicketPriority, { responseMs: number; resolutionMs: number }> = {
  critical: { responseMs: 15 * MINUTE, resolutionMs: 4 * HOUR },
  high: { responseMs: 1 * HOUR, resolutionMs: 8 * HOUR },
  medium: { responseMs: 4 * HOUR, resolutionMs: 24 * HOUR },
  low: { responseMs: 8 * HOUR, resolutionMs: 72 * HOUR },
};

export function computeSlaDue(createdAt: string | Date, priority: TicketPriority): string {
  const start = typeof createdAt === "string" ? new Date(createdAt) : createdAt;
  return new Date(start.getTime() + SLA_POLICY[priority].resolutionMs).toISOString();
}

export type SlaState = "met" | "breached" | "at_risk" | "on_track";

/** At-risk = unresolved with less than 25% of the resolution window left. */
export function slaState(
  ticket: Pick<Ticket, "slaDueAt" | "resolvedAt" | "createdAt" | "priority">,
  now: Date = new Date(),
): SlaState {
  const due = new Date(ticket.slaDueAt).getTime();
  if (ticket.resolvedAt) {
    return new Date(ticket.resolvedAt).getTime() <= due ? "met" : "breached";
  }
  const t = now.getTime();
  if (t > due) return "breached";
  const window = SLA_POLICY[ticket.priority].resolutionMs;
  return due - t < window * 0.25 ? "at_risk" : "on_track";
}

export function isBreached(ticket: Pick<Ticket, "slaDueAt" | "resolvedAt" | "createdAt" | "priority">, now = new Date()) {
  return slaState(ticket, now) === "breached";
}
