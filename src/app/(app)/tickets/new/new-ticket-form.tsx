"use client";

import { Copy } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, CardHeader, Field, Input, Notice, Select, Textarea } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";
import { relativeTime, ticketRef } from "@/lib/format";
import { CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL } from "@/lib/labels";
import { TICKET_CATEGORIES, TICKET_PRIORITIES, type Ticket, type TicketStatus } from "@/lib/types";

interface Dup {
  score: number;
  ticket: { id: string; number: number; title: string; status: TicketStatus; createdAt: string; requesterName: string };
}

export function NewTicketForm({ assets, staff }: { assets: { id: string; name: string; owner: string | null; ownerEmail: string | null }[]; staff: { id: string; name: string }[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ title: "", description: "", requesterName: "", requesterEmail: "", category: "", priority: "", assetId: "", assigneeId: "" });
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [dups, setDups] = useState<Dup[]>([]);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    if (form.title.trim().length < 8 && form.description.trim().length < 20) return;
    const controller = new AbortController();
    const t = setTimeout(() => {
      api<{ candidates: Dup[] }>("/tickets/duplicates", { body: { title: form.title, description: form.description }, signal: controller.signal })
        .then((r) => setDups(r.candidates))
        .catch(() => undefined);
    }, 500);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [form.title, form.description]);

  function pickAsset(id: string) {
    const a = assets.find((x) => x.id === id);
    setForm((f) => ({
      ...f,
      assetId: id,
      requesterName: f.requesterName || a?.owner || "",
      requesterEmail: f.requesterEmail || a?.ownerEmail || "",
    }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = {
        title: form.title,
        description: form.description,
        requesterName: form.requesterName,
        requesterEmail: form.requesterEmail,
        ...(form.category ? { category: form.category } : {}),
        ...(form.priority ? { priority: form.priority } : {}),
        assetId: form.assetId || null,
        assigneeId: form.assigneeId || null,
      };
      const t = await api<Ticket>("/tickets", { body });
      router.push(`/tickets/${t.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "error", "Could not create the ticket."));
      setBusy(false);
    }
  }

  const fe = (p: string) => error?.fieldError(p) ?? null;

  return (
    <div className="grid gap-3 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <form onSubmit={submit} className="grid gap-4 p-4 sm:grid-cols-2" noValidate>
          {error && !error.issues.length ? <Notice tone="bad" className="sm:col-span-2">{error.message}</Notice> : null}
          <Field label="Title" htmlFor="title" error={fe("title")} className="sm:col-span-2" hint="One line that describes the problem, e.g. “Outlook won't open after update”.">
            <Input id="title" value={form.title} onChange={set("title")} maxLength={160} required autoFocus />
          </Field>
          <Field label="Description" htmlFor="description" error={fe("description")} className="sm:col-span-2" hint="What happened, when it started, error messages, what has been tried. Don't paste passwords.">
            <Textarea id="description" rows={7} value={form.description} onChange={set("description")} maxLength={5000} required />
          </Field>
          <Field label="Device (optional)" htmlFor="assetId" className="sm:col-span-2">
            <Select id="assetId" value={form.assetId} onChange={(e) => pickAsset(e.target.value)}>
              <option value="">No device</option>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.owner ? ` — ${a.owner}` : ""}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Requester name" htmlFor="requesterName" error={fe("requesterName")}>
            <Input id="requesterName" value={form.requesterName} onChange={set("requesterName")} required />
          </Field>
          <Field label="Requester email" htmlFor="requesterEmail" error={fe("requesterEmail")}>
            <Input id="requesterEmail" type="email" value={form.requesterEmail} onChange={set("requesterEmail")} required />
          </Field>
          <Field label="Category" htmlFor="category">
            <Select id="category" value={form.category} onChange={set("category")}>
              <option value="">Let AI triage suggest</option>
              {TICKET_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
            </Select>
          </Field>
          <Field label="Priority" htmlFor="priority">
            <Select id="priority" value={form.priority} onChange={set("priority")}>
              <option value="">Let AI triage suggest</option>
              {TICKET_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </Select>
          </Field>
          <Field label="Assignee" htmlFor="assigneeId">
            <Select id="assigneeId" value={form.assigneeId} onChange={set("assigneeId")}>
              <option value="">Unassigned</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <div className="flex items-end justify-end gap-2 sm:col-span-2">
            <Button variant="ghost" onClick={() => router.back()}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy ? "Creating…" : "Create ticket"}</Button>
          </div>
        </form>
      </Card>
      <Card className="self-start">
        <CardHeader title="Possible duplicates" description="Open tickets from the last 14 days with similar wording" />
        {dups.length ? (
          <ul>
            {dups.map((d) => (
              <li key={d.ticket.id} className="border-b border-line px-4 py-2.5 last:border-0">
                <Link href={`/tickets/${d.ticket.id}`} target="_blank" className="text-[13px] font-medium hover:text-accent">
                  <span className="font-mono text-xs text-muted">{ticketRef(d.ticket.number)}</span> {d.ticket.title}
                </Link>
                <p className="mt-0.5 text-xs text-muted">
                  {d.ticket.requesterName} · {STATUS_LABEL[d.ticket.status]} · {relativeTime(d.ticket.createdAt)} · {Math.round(d.score * 100)}% similar
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex items-start gap-2 px-4 py-4 text-xs text-muted">
            <Copy className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            As you type, similar open tickets appear here so you can link to an existing incident instead of opening a new one.
          </div>
        )}
      </Card>
    </div>
  );
}
