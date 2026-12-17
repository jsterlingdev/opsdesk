import { AlertTriangle, CheckCircle2, Clock, FlaskConical } from "lucide-react";
import { HEALTH_LABEL, PRIORITY_LABEL, RUN_STATUS_LABEL, STATUS_LABEL } from "@/lib/labels";
import { slaState } from "@/lib/sla";
import type { AssetHealth, RunStatus, Ticket, TicketPriority, TicketStatus } from "@/lib/types";
import { relativeTime } from "@/lib/format";
import { Badge, Dot, type Tone } from "./ui/primitives";

const STATUS_TONE: Record<TicketStatus, Tone> = { new: "accent", open: "info", in_progress: "info", pending: "warn", resolved: "ok", closed: "neutral" };
export function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <Badge tone={STATUS_TONE[status]}>
      <Dot tone={STATUS_TONE[status]} />
      {STATUS_LABEL[status]}
    </Badge>
  );
}

const PRIORITY_TONE: Record<TicketPriority, Tone> = { low: "neutral", medium: "info", high: "warn", critical: "bad" };
export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  return <Badge tone={PRIORITY_TONE[priority]}>{PRIORITY_LABEL[priority]}</Badge>;
}

export function SlaBadge({ ticket, now }: { ticket: Pick<Ticket, "slaDueAt" | "resolvedAt" | "createdAt" | "priority">; now?: Date }) {
  const state = slaState(ticket, now);
  if (state === "met") return <Badge tone="ok" title="Resolved within SLA"><CheckCircle2 className="size-3" aria-hidden />Met</Badge>;
  if (state === "breached")
    return (
      <Badge tone="bad" title={`SLA target was ${new Date(ticket.slaDueAt).toUTCString()}`}>
        <AlertTriangle className="size-3" aria-hidden />
        {ticket.resolvedAt ? "Missed" : "Breached"}
      </Badge>
    );
  return (
    <Badge tone={state === "at_risk" ? "warn" : "neutral"} title={`Due ${new Date(ticket.slaDueAt).toUTCString()}`}>
      <Clock className="size-3" aria-hidden />
      {relativeTime(ticket.slaDueAt, now).replace(/^in /, "")} left
    </Badge>
  );
}

const HEALTH_TONE: Record<AssetHealth, Tone> = { healthy: "ok", warning: "warn", critical: "bad", unknown: "neutral" };
export function HealthBadge({ health }: { health: AssetHealth }) {
  return (
    <Badge tone={HEALTH_TONE[health]}>
      <Dot tone={HEALTH_TONE[health]} />
      {HEALTH_LABEL[health]}
    </Badge>
  );
}

const RUN_TONE: Record<RunStatus, Tone> = { pending_approval: "warn", running: "info", succeeded: "ok", failed: "bad", rejected: "neutral", cancelled: "neutral" };
export function RunStatusBadge({ status }: { status: RunStatus }) {
  return (
    <Badge tone={RUN_TONE[status]}>
      <Dot tone={RUN_TONE[status]} />
      {RUN_STATUS_LABEL[status]}
    </Badge>
  );
}

/** Marks anything that only simulates an external system (directory, M365, endpoint management, email). */
export function SimulatedBadge({ label = "Simulated" }: { label?: string }) {
  return (
    <Badge tone="sim" title="No real external system is called. The action is simulated and logged.">
      <FlaskConical className="size-3" aria-hidden />
      {label}
    </Badge>
  );
}
