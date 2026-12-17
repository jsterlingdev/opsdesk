"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Markdown } from "@/components/markdown";
import { Button, Card, Field, Input, Notice, Textarea } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/format";
import type { KbArticle } from "@/lib/types";

type Initial = Pick<KbArticle, "id" | "title" | "category" | "tags" | "summary" | "body"> | null;

export function ArticleEditor({ initial, categories }: { initial: Initial; categories: string[] }) {
  const router = useRouter();
  const [f, setF] = useState({
    title: initial?.title ?? "",
    category: initial?.category ?? "",
    tags: initial?.tags.join(", ") ?? "",
    summary: initial?.summary ?? "",
    body: initial?.body ?? "## Symptoms\n- \n\n## Resolution\n1. \n\n## When to escalate\n",
  });
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = { ...f, tags: f.tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean) };
    try {
      const saved = await api<KbArticle>(initial ? `/kb/${initial.id}` : "/kb", { method: initial ? "PATCH" : "POST", body });
      router.push(`/kb/${saved.slug}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "error", "Save failed."));
      setBusy(false);
    }
  }
  const fe = (p: string) => error?.fieldError(p) ?? null;

  return (
    <form onSubmit={submit} className="grid gap-3" noValidate>
      {error && !error.issues.length ? <Notice tone="bad">{error.message}</Notice> : null}
      <Card className="grid gap-4 p-4 md:grid-cols-2">
        <Field label="Title" htmlFor="title" error={fe("title")} className="md:col-span-2">
          <Input id="title" value={f.title} onChange={set("title")} maxLength={160} />
        </Field>
        <Field label="Category" htmlFor="category" error={fe("category")}>
          <Input id="category" list="kb-categories" value={f.category} onChange={set("category")} maxLength={60} />
          <datalist id="kb-categories">
            {categories.map((c) => <option key={c} value={c} />)}
          </datalist>
        </Field>
        <Field label="Tags" htmlFor="tags" hint="Comma-separated, e.g. vpn, globalprotect, remote" error={fe("tags")}>
          <Input id="tags" value={f.tags} onChange={set("tags")} />
        </Field>
        <Field label="Summary" htmlFor="summary" error={fe("summary")} className="md:col-span-2" hint="One or two sentences. Shown in search results and used by the AI for retrieval.">
          <Textarea id="summary" rows={2} value={f.summary} onChange={set("summary")} maxLength={400} />
        </Field>
      </Card>
      <Card>
        <div className="flex items-center gap-1 border-b border-line px-3 py-2" role="tablist">
          {(["write", "preview"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cn("rounded px-2 py-1 text-xs capitalize", tab === t ? "bg-surface-3 font-medium" : "text-muted hover:text-fg")}>
              {t}
            </button>
          ))}
          <span className="ml-auto text-[11px] text-muted">Markdown: ## headings, lists, **bold**, `code`, ``` code blocks, | tables |</span>
        </div>
        {tab === "write" ? (
          <div className="p-3">
            <label htmlFor="body" className="sr-only">Article body</label>
            <Textarea id="body" rows={22} value={f.body} onChange={set("body")} className="font-mono text-[12.5px]" />
            {fe("body") ? <p className="mt-1 text-xs text-bad">{fe("body")}</p> : null}
          </div>
        ) : (
          <div className="min-h-80 px-5 py-4">
            <Markdown source={f.body} />
          </div>
        )}
      </Card>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : initial ? "Save changes" : "Publish article"}</Button>
      </div>
    </form>
  );
}
