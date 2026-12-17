"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Field, Input, Notice, Textarea } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";

export function MaintenanceForm({ assetId }: { assetId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ kind: "", notes: "", performedAt: new Date().toISOString().slice(0, 10) });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/assets/${assetId}/maintenance`, { body: f });
      setF({ kind: "", notes: "", performedAt: new Date().toISOString().slice(0, 10) });
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <div className="border-t border-line p-3">
        <Button size="sm" onClick={() => setOpen(true)}>Log maintenance</Button>
      </div>
    );
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 border-t border-line p-4">
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Field label="Work performed" htmlFor="m-kind">
        <Input id="m-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} placeholder="e.g. Battery replacement" required />
      </Field>
      <Field label="Notes" htmlFor="m-notes">
        <Textarea id="m-notes" rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} required />
      </Field>
      <Field label="Date" htmlFor="m-date">
        <Input id="m-date" type="date" value={f.performedAt} onChange={(e) => setF({ ...f, performedAt: e.target.value })} required />
      </Field>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        <Button size="sm" type="submit" variant="primary" disabled={busy}>Save</Button>
      </div>
    </form>
  );
}
