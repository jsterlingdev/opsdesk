"use client";

import { ClipboardCopy, CornerDownLeft, FileText, ListChecks, MessageSquareText, Sparkles, Tags } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AiFooter, Citations, Confidence, type AiMeta } from "@/components/ai-result";
import { Badge, Button, Notice, Skeleton } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/format";
import { CATEGORY_LABEL, PRIORITY_LABEL } from "@/lib/labels";
import type { TicketCategory, TicketPriority } from "@/lib/types";
import { useReplyDraft } from "./reply-draft";

type Citation = { id: string; title: string; slug: string };
type Task = "summarize" | "troubleshoot" | "draft_reply" | "classify";
type Result =
  | (AiMeta & { task: "summarize"; result: { summary: string; keyFacts: string[]; nextAction: string } })
  | (AiMeta & { task: "troubleshoot"; result: { likelyCause: string; steps: { title: string; detail: string }[]; confidence: "low" | "medium" | "high"; uncertainty: string; citations: Citation[] } })
  | (AiMeta & { task: "draft_reply"; result: { body: string; citations: Citation[] } })
  | (AiMeta & { task: "classify"; result: { category: TicketCategory; priority: TicketPriority; confidence: number; rationale: string } });

const TASKS: { task: Task; label: string; icon: typeof Sparkles }[] = [
  { task: "summarize", label: "Summarize", icon: FileText },
  { task: "troubleshoot", label: "Troubleshoot", icon: ListChecks },
  { task: "draft_reply", label: "Draft reply", icon: MessageSquareText },
  { task: "classify", label: "Re-triage", icon: Tags },
];

export function AiPanel({ ticketId, current }: { ticketId: string; current: { category: TicketCategory; priority: TicketPriority } }) {
  const router = useRouter();
  const { setDraft } = useReplyDraft();
  const [active, setActive] = useState<Task | null>(null);
  const [results, setResults] = useState<Partial<Record<Task, Result>>>({});
  const [loading, setLoading] = useState<Task | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);

  async function run(task: Task) {
    setActive(task);
    setError(null);
    setLoading(task);
    try {
      const r = await api<Result>(`/tickets/${ticketId}/ai`, { body: { task } });
      setResults((prev) => ({ ...prev, [task]: r }));
      if (task === "summarize" || task === "classify") router.refresh();
      if (task === "classify") setApplied(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The AI request failed.");
    } finally {
      setLoading(null);
    }
  }

  async function applyTriage(r: Extract<Result, { task: "classify" }>) {
    await api(`/tickets/${ticketId}`, { method: "PATCH", body: { category: r.result.category, priority: r.result.priority } });
    setApplied(true);
    router.refresh();
  }

  const r = active ? results[active] : undefined;

  return (
    <div>
      <div className="flex flex-wrap gap-1.5 border-b border-line p-3" role="toolbar" aria-label="AI actions">
        {TASKS.map(({ task, label, icon: Icon }) => (
          <Button key={task} size="sm" variant={active === task ? "primary" : "secondary"} disabled={loading !== null} onClick={() => run(task)} aria-pressed={active === task}>
            <Icon className="size-3.5" aria-hidden />
            {label}
          </Button>
        ))}
      </div>
      <div className="p-4" aria-live="polite" aria-busy={loading !== null}>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        ) : !r ? (
          !error ? (
            <p className="flex items-start gap-2 text-xs text-muted">
              <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              Ask the assistant to summarize the thread, suggest troubleshooting steps from the knowledge base, draft a reply, or re-check category and priority. Nothing is changed or sent without you.
            </p>
          ) : null
        ) : r.task === "summarize" ? (
          <div className="animate-in text-[13px]">
            <p className="text-fg">{r.result.summary}</p>
            {r.result.keyFacts.length ? (
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-fg-2">
                {r.result.keyFacts.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            ) : null}
            <p className="mt-2 text-fg-2">
              <span className="font-medium text-fg">Next action:</span> {r.result.nextAction}
            </p>
            <AiFooter meta={r}>The summary is saved on the ticket.</AiFooter>
          </div>
        ) : r.task === "troubleshoot" ? (
          <div className="animate-in text-[13px]">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">Likely cause</p>
              <Confidence level={r.result.confidence} />
            </div>
            <p className="mt-1 text-fg-2">{r.result.likelyCause}</p>
            <ol className="mt-3 space-y-2">
              {r.result.steps.map((s, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-surface-3 text-[11px] font-medium tabular">{i + 1}</span>
                  <span>
                    <span className="font-medium">{s.title}</span>
                    <span className="block text-fg-2">{s.detail}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div className="mt-3 rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-fg-2">
              <span className="font-medium text-fg">What I&apos;m not sure about: </span>
              {r.result.uncertainty}
            </div>
            <p className="mt-3 mb-1 text-xs font-medium text-fg-2">Sources</p>
            <Citations items={r.result.citations} />
            <AiFooter meta={r} />
          </div>
        ) : r.task === "draft_reply" ? (
          <div className="animate-in">
            <pre className="rounded-md border border-line bg-surface-2 p-3 font-sans text-[13px] whitespace-pre-wrap text-fg">{r.result.body}</pre>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => setDraft(r.result.body)}>
                <CornerDownLeft className="size-3.5" aria-hidden />
                Use as reply
              </Button>
              <Button size="sm" onClick={() => navigator.clipboard.writeText(r.result.body)}>
                <ClipboardCopy className="size-3.5" aria-hidden />
                Copy
              </Button>
            </div>
            {r.result.citations.length ? (
              <>
                <p className="mt-3 mb-1 text-xs font-medium text-fg-2">Based on</p>
                <Citations items={r.result.citations} />
              </>
            ) : null}
            <AiFooter meta={r}>The draft is not sent until you send it from the reply box.</AiFooter>
          </div>
        ) : (
          <div className="animate-in text-[13px]">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={r.result.category === current.category ? "neutral" : "accent"}>{CATEGORY_LABEL[r.result.category]}</Badge>
              <Badge tone={r.result.priority === current.priority ? "neutral" : "accent"}>{PRIORITY_LABEL[r.result.priority]}</Badge>
              <span className="text-xs text-muted tabular">{Math.round(r.result.confidence * 100)}% confidence</span>
            </div>
            <p className="mt-2 text-fg-2">{r.result.rationale}</p>
            {r.result.category !== current.category || r.result.priority !== current.priority ? (
              <Button size="sm" className={cn("mt-3")} disabled={applied} onClick={() => applyTriage(r)}>
                {applied ? "Applied" : "Apply suggestion"}
              </Button>
            ) : (
              <p className="mt-2 text-xs text-muted">Matches the ticket&apos;s current category and priority.</p>
            )}
            <AiFooter meta={r} />
          </div>
        )}
      </div>
    </div>
  );
}
