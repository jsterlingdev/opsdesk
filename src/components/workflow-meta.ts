import type { Workflow, WorkflowTrigger } from "@/lib/types";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const EVENT_LABEL: Record<string, string> = {
  "ticket.created": "When a ticket is created",
  "ticket.updated": "When a ticket is updated",
  "diagnostic.imported": "When a diagnostic report is imported",
  "asset.alert": "When a device alert is raised",
};

export function triggerLabel(t: WorkflowTrigger): string {
  if (t.type === "manual") return "Run manually";
  if (t.type === "event") return EVENT_LABEL[t.event] ?? t.event;
  if (t.schedule.kind === "interval") return t.schedule.minutes % 60 === 0 ? `Every ${t.schedule.minutes / 60 === 1 ? "hour" : `${t.schedule.minutes / 60} hours`}` : `Every ${t.schedule.minutes} minutes`;
  return `Weekly, ${DAYS[t.schedule.dayOfWeek]} ${String(t.schedule.hour).padStart(2, "0")}:00 UTC`;
}

export function triggerKind(w: Pick<Workflow, "trigger">): string {
  return w.trigger.type === "manual" ? "Manual" : w.trigger.type === "event" ? "Event" : "Schedule";
}
