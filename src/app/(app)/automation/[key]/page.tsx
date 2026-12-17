import { GitBranch, RotateCcw } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RunStatusBadge, SimulatedBadge } from "@/components/status";
import { Badge, Card, CardHeader, DescriptionList, EmptyState, PageHeader } from "@/components/ui/primitives";
import { triggerLabel } from "@/components/workflow-meta";
import { formatDateTime, relativeTime } from "@/lib/format";
import { ACTIONS } from "@/server/automation/actions";
import { describeCondition } from "@/server/automation/conditions";
import { requirePageUser } from "@/server/auth/page";
import { RunPanel } from "./run-panel";

export const metadata: Metadata = { title: "Workflow" };

export default async function WorkflowPage({ params }: PageProps<"/automation/[key]">) {
  const { key } = await params;
  const { ctx, can } = await requirePageUser();
  const wf = await ctx.store.workflows.findOne({ key });
  if (!wf) notFound();
  const runs = await ctx.store.workflowRuns.list({ where: { workflowId: wf.id }, orderBy: [{ field: "createdAt", dir: "desc" }], limit: 15 });
  const now = new Date();

  return (
    <>
      <PageHeader
        breadcrumb={<Link href="/automation" className="hover:text-fg">Automation</Link>}
        title={wf.name}
        description={wf.description}
      />
      <div className="grid gap-3 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-3 xl:col-span-2">
          <Card>
            <CardHeader title="Steps" description="Executed in order. Each step's parameters are rendered from the trigger payload, input and earlier step outputs." />
            <ol className="px-4 py-3">
              {wf.steps.map((s, i) => {
                const a = ACTIONS[s.action];
                return (
                  <li key={s.key} className="relative flex gap-3 pb-4 last:pb-0">
                    {i < wf.steps.length - 1 ? <span className="absolute top-6 bottom-0 left-[11px] w-px bg-line" aria-hidden /> : null}
                    <span className="z-10 grid size-6 shrink-0 place-items-center rounded-full border border-line-strong bg-surface text-[11px] font-medium tabular">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-1.5 text-[13px]">
                        <span className="font-medium">{s.name}</span>
                        {a?.kind === "simulated" ? <SimulatedBadge label={`Simulated · ${a.system}`} /> : <Badge>{a?.system ?? "OpsDesk"}</Badge>}
                        {s.retries ? <Badge tone="info"><RotateCcw className="size-3" aria-hidden />{s.retries} retries</Badge> : null}
                        {s.continueOnError ? <Badge>Continues on error</Badge> : null}
                      </p>
                      <p className="mt-0.5 font-mono text-[11.5px] text-muted">{s.action}</p>
                      {s.when ? (
                        <p className="mt-1 inline-flex items-center gap-1 text-xs text-fg-2">
                          <GitBranch className="size-3 text-muted" aria-hidden /> Only when <code className="font-mono text-[11.5px]">{describeCondition(s.when)}</code>
                        </p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>

          {can("workflow.run") ? (
            <RunPanel
              workflow={{ id: wf.id, name: wf.name, enabled: wf.enabled, requiresApproval: wf.requiresApproval, triggerType: wf.trigger.type, inputFields: wf.inputFields }}
            />
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <Card>
            <CardHeader title="Configuration" />
            <div className="p-4">
              <DescriptionList
                items={[
                  ["Trigger", triggerLabel(wf.trigger)],
                  ["Conditions", wf.conditions ? <code key="c" className="font-mono text-[11.5px]">{describeCondition(wf.conditions)}</code> : "None"],
                  ["Approval", wf.requiresApproval ? <Badge key="a" tone="warn">Admin approval required</Badge> : "Not required"],
                  ["Status", wf.enabled ? <Badge key="s" tone="ok">Enabled</Badge> : <Badge key="s">Disabled</Badge>],
                  ["Category", wf.category],
                  ...(wf.trigger.type === "schedule" ? ([["Last scheduled", formatDateTime(wf.lastScheduledAt)]] as [string, string][]) : []),
                ]}
              />
            </div>
          </Card>
          <Card>
            <CardHeader title="Run history" actions={<Link href={`/automation/runs?workflowId=${wf.id}`} className="text-xs text-accent hover:underline">All runs</Link>} />
            {runs.length ? (
              <ul>
                {runs.map((r) => (
                  <li key={r.id} className="border-b border-line last:border-0">
                    <Link href={`/automation/runs/${r.id}`} className="flex items-center gap-2 px-4 py-2 text-[13px] hover:bg-surface-2">
                      <RunStatusBadge status={r.status} />
                      {r.dryRun ? <Badge>Dry run</Badge> : null}
                      <span className="min-w-0 flex-1 truncate text-xs text-muted">{r.requestedByName}</span>
                      <span className="text-xs text-muted">{relativeTime(r.createdAt, now)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No runs yet" />
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
