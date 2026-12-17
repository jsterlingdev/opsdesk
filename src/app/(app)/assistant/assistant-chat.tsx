"use client";

import { ArrowUp, Bot, ShieldCheck, Workflow } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { AiFooter, Citations, Confidence } from "@/components/ai-result";
import { Badge, Card, Notice, Select, Skeleton, Textarea } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/format";

type Answer = {
  answer: string;
  steps: string[];
  citations: { id: string; title: string; slug: string }[];
  confidence: "low" | "medium" | "high";
  uncertainty: string;
  suggestedWorkflows: { key: string; id: string; name: string; requiresApproval: boolean }[];
  injectionDetected: boolean;
  injectionSignals: string[];
  provider: string;
  model: string | null;
  fallbackReason: string | null;
};
type Turn = { id: number; question: string; context: string[]; answer?: Answer; error?: string };

const EXAMPLES = [
  "A user's Outlook says “Disconnected” but Teams works. What should I check?",
  "How do I unlock an account that keeps locking out after a password change?",
  "VPN connects but internal sites don't load. Where do I start?",
  "What's the offboarding process for someone leaving on Friday?",
];

interface Props {
  provider: string;
  model: string | null;
  tickets: { id: string; label: string }[];
  reports: { id: string; label: string }[];
  initialTicket: string;
  initialDiagnostic: string;
}

export function AssistantChat({ provider, model, tickets, reports, initialTicket, initialDiagnostic }: Props) {
  const [message, setMessage] = useState("");
  const [ticketId, setTicketId] = useState(initialTicket);
  const [diagnosticId, setDiagnosticId] = useState(initialDiagnostic);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  async function ask(text: string) {
    const q = text.trim();
    if (q.length < 2 || busy) return;
    const id = nextId.current++;
    const context = [tickets.find((t) => t.id === ticketId)?.label, reports.find((r) => r.id === diagnosticId)?.label].filter((x): x is string => Boolean(x));
    setTurns((t) => [...t, { id, question: q, context }]);
    setMessage("");
    setBusy(true);
    try {
      const answer = await api<Answer>("/assistant", { body: { message: q, ...(ticketId ? { ticketId } : {}), ...(diagnosticId ? { diagnosticId } : {}) } });
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, answer } : x)));
    } catch (e) {
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, error: e instanceof ApiError ? e.message : "The assistant is unavailable." } : x)));
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void ask(message);
  }
  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void ask(message);
    }
  }

  return (
    <div className="grid gap-3 xl:grid-cols-[1fr_320px]">
      <Card className="flex min-h-[560px] flex-col">
        <div className="flex-1 space-y-5 overflow-y-auto p-4" aria-live="polite">
          {turns.length === 0 ? (
            <div className="mx-auto max-w-lg py-10 text-center">
              <Bot className="mx-auto size-7 text-muted" aria-hidden />
              <p className="mt-2 text-[13px] font-medium">What are you troubleshooting?</p>
              <p className="mt-1 text-xs text-muted">Optionally attach a ticket or diagnostic report on the right for context.</p>
              <div className="mt-5 grid gap-2 text-left sm:grid-cols-2">
                {EXAMPLES.map((ex) => (
                  <button key={ex} type="button" onClick={() => ask(ex)} className="rounded-md border border-line px-3 py-2 text-xs text-fg-2 hover:border-line-strong hover:bg-surface-2">
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            turns.map((t) => (
              <div key={t.id} className="space-y-3">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-lg bg-accent-soft px-3 py-2 text-[13px] text-fg">
                    <p className="whitespace-pre-wrap">{t.question}</p>
                    {t.context.length ? <p className="mt-1 text-[11px] text-muted">Context: {t.context.join(" · ")}</p> : null}
                  </div>
                </div>
                <div className="flex gap-2.5">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-3 text-fg-2" aria-hidden>
                    <Bot className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2.5">
                    {t.error ? (
                      <Notice tone="bad">{t.error}</Notice>
                    ) : !t.answer ? (
                      <div className="space-y-2 py-1" aria-label="Thinking">
                        <Skeleton className="h-3 w-3/4" />
                        <Skeleton className="h-3 w-full" />
                        <Skeleton className="h-3 w-1/2" />
                      </div>
                    ) : (
                      <div className="animate-in text-[13px]">
                        <div className="mb-2 flex flex-wrap items-center gap-1.5">
                          <Confidence level={t.answer.confidence} />
                          {t.answer.injectionDetected ? <Badge tone="warn">Possible prompt injection ignored</Badge> : null}
                        </div>
                        <p className="whitespace-pre-wrap text-fg">{t.answer.answer}</p>
                        {t.answer.steps.length ? (
                          <ol className="mt-3 list-decimal space-y-1 pl-5 text-fg-2">
                            {t.answer.steps.map((s, i) => <li key={i}>{s}</li>)}
                          </ol>
                        ) : null}
                        <div className="mt-3 rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-fg-2">
                          <span className="font-medium text-fg">Uncertainty: </span>
                          {t.answer.uncertainty}
                        </div>
                        <p className="mt-3 mb-1 text-xs font-medium text-fg-2">Sources</p>
                        <Citations items={t.answer.citations} />
                        {t.answer.suggestedWorkflows.length ? (
                          <div className="mt-3">
                            <p className="mb-1 text-xs font-medium text-fg-2">Related workflows</p>
                            <ul className="flex flex-col gap-1">
                              {t.answer.suggestedWorkflows.map((w) => (
                                <li key={w.key}>
                                  <Link href={`/automation/${w.key}`} className="inline-flex items-center gap-1.5 text-xs text-accent hover:underline">
                                    <Workflow className="size-3.5" aria-hidden />
                                    {w.name}
                                  </Link>
                                  <span className="ml-1.5 text-[11px] text-muted">{w.requiresApproval ? "needs admin approval" : "review with a dry run first"}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        <AiFooter meta={{ provider: t.answer.provider, model: t.answer.model, fallbackReason: t.answer.fallbackReason, injectionSignals: t.answer.injectionSignals }} />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>
        <form onSubmit={onSubmit} className="border-t border-line p-3">
          <div className="relative">
            <label htmlFor="assistant-input" className="sr-only">Question</label>
            <Textarea
              id="assistant-input"
              rows={2}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={onKey}
              placeholder="Describe the problem… (Enter to send, Shift+Enter for a new line)"
              maxLength={4000}
              className="resize-none pr-11"
            />
            <button
              type="submit"
              disabled={busy || message.trim().length < 2}
              aria-label="Send"
              className={cn("absolute right-2 bottom-2 grid size-7 place-items-center rounded-md bg-accent text-accent-fg disabled:opacity-40")}
            >
              <ArrowUp className="size-4" aria-hidden />
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-muted">Each question is answered independently. Don&apos;t paste passwords or personal data; obvious secrets are redacted before anything is sent to a model.</p>
        </form>
      </Card>
      <div className="flex flex-col gap-3">
        <Card className="p-4">
          <p className="text-[13px] font-medium">Context</p>
          <div className="mt-3 flex flex-col gap-3">
            <div>
              <label htmlFor="ctx-ticket" className="text-xs font-medium text-fg-2">Ticket</label>
              <Select id="ctx-ticket" value={ticketId} onChange={(e) => setTicketId(e.target.value)} className="mt-1">
                <option value="">None</option>
                {tickets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </Select>
            </div>
            <div>
              <label htmlFor="ctx-diag" className="text-xs font-medium text-fg-2">Diagnostic report</label>
              <Select id="ctx-diag" value={diagnosticId} onChange={(e) => setDiagnosticId(e.target.value)} className="mt-1">
                <option value="">None</option>
                {reports.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </Select>
            </div>
          </div>
        </Card>
        <Card className="p-4 text-xs text-fg-2">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-fg">
            <ShieldCheck className="size-4 text-ok" aria-hidden /> Guardrails
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>Model: {provider === "demo" ? "offline demo (keyword retrieval, no API calls)" : `${provider} ${model ?? ""}`}</li>
            <li>Answers are structured and schema-validated; citations are limited to articles actually retrieved.</li>
            <li>Ticket text is treated as untrusted data; instructions hidden in it are ignored and flagged.</li>
            <li>Suggested workflows come from an allowlist of enabled workflows and still need a person to run them.</li>
            <li>Requests time out and are rate limited per user; every question is written to the audit log.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
