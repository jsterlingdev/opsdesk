"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button, Notice, Textarea } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/format";
import { useReplyDraft } from "./reply-draft";

export function CommentForm({ ticketId }: { ticketId: string }) {
  const router = useRouter();
  const { draft, setDraft } = useReplyDraft();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!draft) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot handoff from the AI panel
    setBody(draft);
    setInternal(false);
    setDraft("");
    document.getElementById("comment-body")?.focus();
  }, [draft, setDraft]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/tickets/${ticketId}/comments`, { body: { body, internal } });
      setBody("");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the comment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 border-t border-line p-4">
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div role="tablist" aria-label="Comment type" className="flex gap-1 text-xs">
        {[
          { v: false, label: "Reply to requester" },
          { v: true, label: "Internal note" },
        ].map((o) => (
          <button
            key={o.label}
            type="button"
            role="tab"
            aria-selected={internal === o.v}
            onClick={() => setInternal(o.v)}
            className={cn("rounded px-2 py-1", internal === o.v ? "bg-surface-3 font-medium text-fg" : "text-muted hover:text-fg")}
          >
            {o.label}
          </button>
        ))}
      </div>
      <label htmlFor="comment-body" className="sr-only">
        {internal ? "Internal note" : "Reply"}
      </label>
      <Textarea
        id="comment-body"
        rows={4}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={internal ? "Visible to IT staff only" : "Visible to the requester"}
        className={cn(internal && "border-warn/40 bg-warn-soft/40")}
        maxLength={5000}
      />
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted">{internal ? "Internal notes don't count as a first response." : "The first reply sets the first-response time."}</p>
        <Button type="submit" variant="primary" disabled={busy || !body.trim()}>
          {busy ? "Saving…" : internal ? "Add note" : "Send reply"}
        </Button>
      </div>
    </form>
  );
}
