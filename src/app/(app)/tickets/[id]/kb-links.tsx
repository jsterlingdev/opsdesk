"use client";

import { BookOpen, Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/primitives";
import { api } from "@/lib/api-client";

type Article = { id: string; title: string; slug: string; summary?: string };

export function KbLinks({ ticketId, linked, suggested, editable }: { ticketId: string; linked: Article[]; suggested: Article[]; editable: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Article[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const c = new AbortController();
    const t = setTimeout(() => {
      api<{ items: Article[] }>(`/kb?q=${encodeURIComponent(q.trim())}`, { signal: c.signal })
        .then((r) => setResults(r.items.slice(0, 6)))
        .catch(() => undefined);
    }, 250);
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [q]);

  async function link(articleId: string) {
    setBusy(true);
    await api(`/tickets/${ticketId}/kb-links`, { body: { articleId } }).catch(() => undefined);
    setQ("");
    setResults([]);
    setBusy(false);
    router.refresh();
  }
  async function unlink(articleId: string) {
    setBusy(true);
    await api(`/tickets/${ticketId}/kb-links/${articleId}`, { method: "DELETE" }).catch(() => undefined);
    setBusy(false);
    router.refresh();
  }

  const linkedIds = new Set(linked.map((a) => a.id));
  const unlinkedSuggestions = suggested.filter((s) => !linkedIds.has(s.id));

  return (
    <div className="flex flex-col gap-3 p-4">
      {linked.length ? (
        <ul className="flex flex-col gap-1.5">
          {linked.map((a) => (
            <li key={a.id} className="flex items-start gap-2 text-[13px]">
              <BookOpen className="mt-0.5 size-3.5 shrink-0 text-muted" aria-hidden />
              <Link href={`/kb/${a.slug}`} className="min-w-0 flex-1 hover:text-accent">
                {a.title}
              </Link>
              {editable ? (
                <button type="button" disabled={busy} onClick={() => unlink(a.id)} className="text-muted hover:text-bad" aria-label={`Unlink ${a.title}`}>
                  <X className="size-3.5" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted">No articles linked yet.</p>
      )}
      {editable && unlinkedSuggestions.length ? (
        <div>
          <p className="mb-1 text-[11px] font-medium tracking-wide text-muted uppercase">Recommended</p>
          <ul className="flex flex-col gap-1">
            {unlinkedSuggestions.map((a) => (
              <li key={a.id} className="flex items-start gap-2 text-[13px]">
                <button type="button" disabled={busy} onClick={() => link(a.id)} className="mt-0.5 text-muted hover:text-accent" aria-label={`Link ${a.title}`}>
                  <Plus className="size-3.5" />
                </button>
                <Link href={`/kb/${a.slug}`} className="text-fg-2 hover:text-accent">
                  {a.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {editable ? (
        <div className="relative">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search articles to link" aria-label="Search knowledge base articles to link" />
          {q.trim().length >= 2 && results.length ? (
            <ul className="absolute z-20 mt-1 w-full rounded-md border border-line bg-surface shadow-lg">
              {results.map((a) => (
                <li key={a.id}>
                  <button type="button" disabled={linkedIds.has(a.id)} onClick={() => link(a.id)} className="block w-full px-3 py-2 text-left text-[13px] hover:bg-surface-2 disabled:opacity-50">
                    {a.title}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
