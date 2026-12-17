import { AlertCircle, Bug, Info, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RunStatusBadge, SimulatedBadge } from "@/components/status";
import { Badge, Card, CardHeader, DescriptionList, Notice, PageHeader } from "@/components/ui/primitives";
import { cn, formatDateTime, formatDuration, ticketRef } from "@/lib/format";
import type { LogLevel } from "@/lib/types";
import { canApproveRun } from "@/server/auth/permissions";
import { requirePageUser } from "@/server/auth/page";
import { isUuid } from "@/server/page-helpers";
import { RunActions } from "./run-actions";

export const metadata: Metadata = { title: "Workflow run" };

const LEVEL_ICON: Record<LogLevel, typeof Info> = { info: Info, warn: TriangleAlert, error: AlertCircle, debug: Bug };
const LEVEL_TONE: Record<LogLevel, string> = { info: "text-info", warn: "text-warn", error: "text-bad", debug: "text-muted" };

function Report({ output }: { output: Record<string, unknown> }) {
  const list = (k: string) => (Array.isArray(output[k]) ? (output[k] as string[]) : []);
  return (
    <div className="space-y-3 p-4 text-[13px]">
      <p className="font-medium">{String(output.headline)}</p>
      {(["highlights", "risks", "recommendations"] as const).map((k) =>
        list(k).length ? (
          <div key={k}>
            <p className="mb-1 text-[11px] font-medium tracking-wide text-muted uppercase">{k}</p>
            <ul className="list-disc space-y-0.5 pl-5 text-fg-2">
              {list(k).map((x, i) => <li key={i}>{x}</li>)}
            </ul>
          </div>
        ) : null,
      )}
    </div>
  );
}

export default async function RunPage({ params }: PageProps<"/automation/runs/[id]">) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { ctx, user, can } = await requirePageUser();
  const run = await ctx.store.workflowRuns.get(id);
  if (!run) notFound();
  const [logs, wf, approver, retries] = await Promise.all([
    ctx.store.workflowRunLogs.list({ where: { runId: run.id }, orderBy: [{ field: "createdAt", dir: "asc" }] }),
    ctx.store.workflows.get(run.workflowId),
    run.approvedBy ? ctx.store.profiles.get(run.approvedBy) : Promise.resolve(null),
    ctx.store.workflowRuns.list({ where: { retryOf: run.id } }),
  ]);
  const approval = canApproveRun(user, run);
  const input = (run.context.input ?? {}) as Record<string, string>;
  const ticketCtx = run.context.ticket as { id?: string; number?: number; title?: string } | undefined;
  const reportCtx = run.context.report as { hostname?: string; assetId?: string } | undefined;
  const createdTicket = run.output.ticketId as string | undefined;
  const isReport = typeof run.output.headline === "string";
  const stepStatus = (run.output.stepStatus ?? {}) as Record<string, string>;

  return (
    <>
      <PageHeader
        breadcrumb={<><Link href="/automation" className="hover:text-fg">Automation</Link> / <Link href="/automation/runs" className="hover:text-fg">Runs</Link></>}
        title={run.workflowName}
        description={
          <span className="flex flex-wrap items-center gap-1.5 pt-1">
            <RunStatusBadge status={run.status} />
            {run.dryRun ? <Badge>Dry run — nothing executed</Badge> : null}
            {run.attempt > 1 ? <Badge tone="info">Attempt {run.attempt}</Badge> : null}
            {run.context.sample ? <Badge tone="info">Sample payload</Badge> : null}
          </span>
        }
        actions={
          <RunActions
            runId={run.id}
            canApprove={run.status === "pending_approval" && can("run.approve") && approval.ok}
            approveBlockedReason={run.status === "pending_approval" && can("run.approve") && !approval.ok ? approval.reason : null}
            canRetry={run.status === "failed" && !run.dryRun && can("workflow.run") && retries.length === 0}
          />
        }
      />

      {run.status === "pending_approval" ? (
        <Notice tone="warn" className="mb-3" title="Waiting for approval">
          Nothing has executed yet. {can("run.approve") ? (approval.ok ? "Review the input and planned steps, then approve or reject." : approval.reason) : "An admin must approve this run."}
        </Notice>
      ) : null}
      {run.error ? <Notice tone="bad" className="mb-3" title="Run failed">{run.error}</Notice> : null}
      {run.rejectionReason ? <Notice tone="neutral" className="mb-3" title="Rejected">{run.rejectionReason}</Notice> : null}
      {retries.length ? (
        <Notice tone="info" className="mb-3">
          Retried as <Link href={`/automation/runs/${retries[0]!.id}`} className="text-accent hover:underline">attempt {retries[0]!.attempt}</Link>.
        </Notice>
      ) : null}

      <div className="grid gap-3 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-3 xl:col-span-2">
          {isReport ? (
            <Card>
              <CardHeader title="Weekly IT report" description="Generated from live metrics" />
              <Report output={run.output} />
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Execution log" description={`${logs.length} entries`} />
            {logs.length ? (
              <ol className="divide-y divide-line font-mono text-[12px]">
                {logs.map((l) => {
                  const Icon = LEVEL_ICON[l.level];
                  return (
                    <li key={l.id} className="flex gap-2.5 px-4 py-2">
                      <Icon className={cn("mt-0.5 size-3.5 shrink-0", LEVEL_TONE[l.level])} aria-label={l.level} />
                      <span className="w-16 shrink-0 text-muted">{new Date(l.createdAt).toISOString().slice(11, 19)}</span>
                      <span className="min-w-0 flex-1 break-words text-fg-2">
                        <span className="text-muted">[{l.stepKey}]</span> {l.message}
                      </span>
                      {l.simulated ? <span className="shrink-0 font-sans"><SimulatedBadge /></span> : null}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="px-4 py-3 text-xs text-muted">No log entries yet.</p>
            )}
          </Card>
          {wf ? (
            <Card>
              <CardHeader title="Steps" />
              <ul className="px-4 py-2">
                {wf.steps.map((s, i) => (
                  <li key={s.key} className="flex items-center gap-2 py-1 text-[13px]">
                    <span className="w-5 text-xs text-muted tabular">{i + 1}.</span>
                    <span className="flex-1">{s.name}</span>
                    {stepStatus[s.key] ? (
                      <Badge tone={stepStatus[s.key] === "succeeded" ? "ok" : stepStatus[s.key] === "failed" ? "bad" : "neutral"}>{stepStatus[s.key]}</Badge>
                    ) : (
                      <span className="text-xs text-muted">{run.status === "pending_approval" ? "pending" : "not run"}</span>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <Card>
            <CardHeader title="Details" />
            <div className="p-4">
              <DescriptionList
                items={[
                  ["Workflow", wf ? <Link key="w" href={`/automation/${wf.key}`} className="text-accent hover:underline">{wf.name}</Link> : run.workflowName],
                  ["Trigger", <span key="t" className="capitalize">{run.triggerType}</span>],
                  ["Requested by", run.requestedByName],
                  ["Created", formatDateTime(run.createdAt)],
                  ["Approved", run.approvedAt ? `${approver?.fullName ?? "—"}, ${formatDateTime(run.approvedAt)}` : null],
                  ["Started", formatDateTime(run.startedAt)],
                  ["Finished", formatDateTime(run.finishedAt)],
                  ["Duration", run.startedAt && run.finishedAt ? formatDuration(new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime()).replace(/^0m$/, "under a minute") : null],
                ]}
              />
            </div>
          </Card>
          {Object.keys(input).length ? (
            <Card>
              <CardHeader title="Input" />
              <div className="p-4">
                <DescriptionList items={Object.entries(input).map(([k, v]) => [k, v])} />
              </div>
            </Card>
          ) : null}
          {ticketCtx?.id || reportCtx?.assetId || createdTicket ? (
            <Card>
              <CardHeader title="Related" />
              <ul className="space-y-1 p-4 text-[13px]">
                {ticketCtx?.id && !run.context.sample ? (
                  <li>Triggered by <Link href={`/tickets/${ticketCtx.id}`} className="text-accent hover:underline">{ticketCtx.number ? ticketRef(ticketCtx.number) : "ticket"}</Link>{ticketCtx.title ? ` — ${ticketCtx.title}` : ""}</li>
                ) : null}
                {reportCtx?.assetId && !run.context.sample ? (
                  <li>Device <Link href={`/assets/${reportCtx.assetId}`} className="text-accent hover:underline">{reportCtx.hostname ?? "asset"}</Link></li>
                ) : null}
                {createdTicket ? <li>Created <Link href={`/tickets/${createdTicket}`} className="text-accent hover:underline">{run.output.number ? ticketRef(Number(run.output.number)) : "a ticket"}</Link></li> : null}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
