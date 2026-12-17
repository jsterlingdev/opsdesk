"use client";

import { AlertTriangle, Check, CircleSlash, Eye, Play } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { RunStatusBadge, SimulatedBadge } from "@/components/status";
import { Badge, Button, Card, CardHeader, Field, Input, Notice, Select } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/format";
import type { WorkflowInputField, WorkflowRun } from "@/lib/types";

type StepPreview = { key: string; name: string; action: string; kind: "internal" | "simulated" | "unknown"; system: string; description: string; willRun: boolean; conditional: boolean; problem: string | null };
type Preview = { run: WorkflowRun; conditionsMet: boolean; requiresApproval: boolean; steps: StepPreview[] };

interface Props {
  workflow: { id: string; name: string; enabled: boolean; requiresApproval: boolean; triggerType: "manual" | "event" | "schedule"; inputFields: WorkflowInputField[] };
}

export function RunPanel({ workflow }: Props) {
  const router = useRouter();
  const [input, setInput] = useState<Record<string, string>>(() => Object.fromEntries(workflow.inputFields.map((f) => [f.key, ""])));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [run, setRun] = useState<WorkflowRun | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState<"dry" | "real" | null>(null);
  const canRunForReal = workflow.triggerType !== "event";

  async function go(dryRun: boolean, e?: FormEvent) {
    e?.preventDefault();
    setBusy(dryRun ? "dry" : "real");
    setError(null);
    if (dryRun) setRun(null);
    try {
      const clean = Object.fromEntries(Object.entries(input).filter(([, v]) => v.trim() !== ""));
      const res = await api<{ run: WorkflowRun; preview?: Preview }>(`/workflows/${workflow.id}/runs`, { body: { dryRun, input: clean } });
      if (dryRun) setPreview(res.preview ?? null);
      else {
        setRun(res.run);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "error", "Request failed."));
    } finally {
      setBusy(null);
    }
  }

  const fieldError = (k: string) => error?.issues.find((i) => i.path === k || i.path === `input.${k}`)?.message ?? null;

  return (
    <Card>
      <CardHeader
        title="Run this workflow"
        description={
          canRunForReal
            ? "Preview with a dry run first: it renders every step with your input and changes nothing."
            : "This workflow runs automatically on its trigger. A dry run previews it against a labeled sample payload."
        }
      />
      <form onSubmit={(e) => go(true, e)} className="flex flex-col gap-4 p-4" noValidate>
        {!workflow.enabled ? <Notice tone="warn">This workflow is disabled. Dry runs still work; real runs are refused.</Notice> : null}
        {workflow.inputFields.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {workflow.inputFields.map((f) => (
              <Field key={f.key} label={`${f.label}${f.required ? "" : " (optional)"}`} htmlFor={`in-${f.key}`} error={fieldError(f.key)}>
                {f.type === "select" ? (
                  <Select id={`in-${f.key}`} value={input[f.key]} onChange={(e) => setInput({ ...input, [f.key]: e.target.value })}>
                    <option value="">Select…</option>
                    {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                  </Select>
                ) : (
                  <Input id={`in-${f.key}`} type={f.type} placeholder={f.placeholder} value={input[f.key]} onChange={(e) => setInput({ ...input, [f.key]: e.target.value })} />
                )}
              </Field>
            ))}
          </div>
        ) : null}
        {error && (!error.issues.length || !workflow.inputFields.some((f) => fieldError(f.key))) ? <Notice tone="bad">{error.message}</Notice> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="submit" disabled={busy !== null}>
            <Eye className="size-3.5" aria-hidden /> {busy === "dry" ? "Previewing…" : "Dry run"}
          </Button>
          {canRunForReal ? (
            <Button variant="primary" disabled={busy !== null || !workflow.enabled} onClick={() => go(false)}>
              <Play className="size-3.5" aria-hidden /> {busy === "real" ? "Submitting…" : workflow.requiresApproval ? "Request run" : "Run now"}
            </Button>
          ) : null}
        </div>
        {workflow.requiresApproval && canRunForReal ? <p className="-mt-2 text-right text-xs text-muted">An admin other than you must approve before anything executes.</p> : null}
      </form>

      {run ? (
        <div className="border-t border-line p-4">
          <Notice tone={run.status === "failed" ? "bad" : run.status === "pending_approval" ? "warn" : "ok"} title={run.status === "pending_approval" ? "Submitted for approval" : run.status === "succeeded" ? "Run completed" : `Run ${run.status}`}>
            <span className="flex flex-wrap items-center gap-2">
              <RunStatusBadge status={run.status} />
              {run.error ? <span>{run.error}</span> : null}
              <Link href={`/automation/runs/${run.id}`} className="text-accent hover:underline">Open run log</Link>
            </span>
          </Notice>
        </div>
      ) : null}

      {preview ? (
        <div className="border-t border-line p-4" aria-live="polite">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px]">
            <span className="font-medium">Dry run preview</span>
            <Badge tone={preview.conditionsMet ? "ok" : "warn"}>{preview.conditionsMet ? "Conditions met" : "Conditions not met — would not run"}</Badge>
            {preview.requiresApproval ? <Badge tone="warn">Needs approval</Badge> : null}
            {preview.run.context.sample ? <Badge tone="info">Sample payload</Badge> : null}
            <Link href={`/automation/runs/${preview.run.id}`} className="ml-auto text-xs text-accent hover:underline">Saved as dry-run record</Link>
          </div>
          <ol className="flex flex-col gap-2">
            {preview.steps.map((s, i) => (
              <li key={s.key} className={cn("rounded-md border px-3 py-2", s.problem ? "border-bad/40 bg-bad-soft/40" : s.willRun ? "border-line" : "border-dashed border-line opacity-70")}>
                <p className="flex flex-wrap items-center gap-1.5 text-[13px]">
                  <span className="text-xs text-muted tabular">{i + 1}.</span>
                  {s.problem ? <AlertTriangle className="size-3.5 text-bad" aria-hidden /> : s.willRun ? <Check className="size-3.5 text-ok" aria-hidden /> : <CircleSlash className="size-3.5 text-muted" aria-hidden />}
                  <span className="font-medium">{s.name}</span>
                  {s.kind === "simulated" ? <SimulatedBadge /> : null}
                  {!s.willRun ? <span className="text-xs text-muted">skipped{s.conditional ? " (condition false)" : ""}</span> : null}
                </p>
                <p className="mt-0.5 pl-5 text-xs text-fg-2">{s.problem ?? s.description}</p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </Card>
  );
}
