"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, Notice, Select, Textarea } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";
import { CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL } from "@/lib/labels";
import { TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUSES, type Ticket } from "@/lib/types";

type Props = {
  ticket: Pick<Ticket, "id" | "status" | "priority" | "category" | "assigneeId" | "assetId" | "resolutionNotes">;
  staff: { id: string; name: string }[];
  assets: { id: string; name: string }[];
  allowedStatuses: Ticket["status"][];
  editable: boolean;
};

export function TicketProperties({ ticket, staff, assets, allowedStatuses, editable }: Props) {
  const router = useRouter();
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resolving, setResolving] = useState<"resolved" | "closed" | null>(null);
  const [notes, setNotes] = useState(ticket.resolutionNotes ?? "");

  async function patch(field: string, body: Record<string, unknown>) {
    setSaving(field);
    setError(null);
    try {
      await api(`/tickets/${ticket.id}`, { method: "PATCH", body });
      setResolving(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Update failed.");
    } finally {
      setSaving(null);
    }
  }

  function onStatus(value: Ticket["status"]) {
    if ((value === "resolved" || value === "closed") && !ticket.resolutionNotes) {
      setResolving(value);
      return;
    }
    void patch("status", { status: value });
  }

  return (
    <div className="flex flex-col gap-3 p-4">
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Field label="Status" htmlFor="p-status">
        <Select id="p-status" value={resolving ?? ticket.status} disabled={!editable || saving !== null} onChange={(e) => onStatus(e.target.value as Ticket["status"])}>
          {TICKET_STATUSES.map((s) => (
            <option key={s} value={s} disabled={!allowedStatuses.includes(s)}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
      </Field>
      {resolving ? (
        <div className="flex flex-col gap-2 rounded-md border border-line bg-surface-2 p-3">
          <Field label="Resolution notes" htmlFor="p-notes" hint="Required. What fixed it, so the next technician can reuse it.">
            <Textarea id="p-notes" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} autoFocus />
          </Field>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setResolving(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" disabled={notes.trim().length < 5 || saving !== null} onClick={() => patch("status", { status: resolving, resolutionNotes: notes })}>
              Mark {STATUS_LABEL[resolving].toLowerCase()}
            </Button>
          </div>
        </div>
      ) : null}
      <Field label="Priority" htmlFor="p-priority" hint="Changing priority moves the SLA target.">
        <Select id="p-priority" value={ticket.priority} disabled={!editable || saving !== null} onChange={(e) => patch("priority", { priority: e.target.value })}>
          {TICKET_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
        </Select>
      </Field>
      <Field label="Category" htmlFor="p-category">
        <Select id="p-category" value={ticket.category} disabled={!editable || saving !== null} onChange={(e) => patch("category", { category: e.target.value })}>
          {TICKET_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
        </Select>
      </Field>
      <Field label="Assignee" htmlFor="p-assignee">
        <Select id="p-assignee" value={ticket.assigneeId ?? ""} disabled={!editable || saving !== null} onChange={(e) => patch("assignee", { assigneeId: e.target.value || null })}>
          <option value="">Unassigned</option>
          {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </Field>
      <Field label="Device" htmlFor="p-asset">
        <Select id="p-asset" value={ticket.assetId ?? ""} disabled={!editable || saving !== null} onChange={(e) => patch("asset", { assetId: e.target.value || null })}>
          <option value="">No device</option>
          {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </Select>
      </Field>
    </div>
  );
}
