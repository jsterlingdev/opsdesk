import { Clock, Hand, Zap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { RunStatusBadge } from "@/components/status";
import { Badge, ButtonLink, Card, CardHeader, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { triggerLabel } from "@/components/workflow-meta";
import { formatPercent, relativeTime } from "@/lib/format";
import { ACTIONS } from "@/server/automation/actions";
import { requirePageUser } from "@/server/auth/page";
import { SchedulerButton } from "./scheduler-button";
import { WorkflowToggle } from "./workflow-toggle";

export const metadata: Metadata = { title: "Automation" };

const TRIGGER_ICON = { manual: Hand, event: Zap, schedule: Clock } as const;

export default async function AutomationPage() {
  const { ctx, can } = await requirePageUser();
  const now = new Date();
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const [workflows, pending, recent, runs30] = await Promise.all([
    ctx.store.workflows.list({ orderBy: [{ field: "name", dir: "asc" }] }),
    ctx.store.workflowRuns.list({ where: { status: "pending_approval" }, orderBy: [{ field: "createdAt", dir: "asc" }] }),
    ctx.store.workflowRuns.list({ where: { dryRun: false }, orderBy: [{ field: "createdAt", dir: "desc" }], limit: 8 }),
    ctx.store.workflowRuns.list({ where: { dryRun: false, createdAt: { gte: since } }, limit: 5000 }),
  ]);
  const stats = new Map<string, { total: number; ok: number; last: string | null }>();
  for (const r of runs30) {
    const s = stats.get(r.workflowId) ?? { total: 0, ok: 0, last: null };
    if (r.status === "succeeded" || r.status === "failed") {
      s.total++;
      if (r.status === "succeeded") s.ok++;
    }
    if (!s.last || r.createdAt > s.last) s.last = r.createdAt;
    stats.set(r.workflowId, s);
  }

  return (
    <>
      <PageHeader
        title="Automation"
        description="Workflows run on a trigger, check conditions, and execute steps with retries, approvals and full logs. Steps marked Simulated stand in for external systems and change nothing outside OpsDesk."
        actions={
          <>
            <ButtonLink href="/automation/runs">Run history</ButtonLink>
            {can("scheduler.run") ? <SchedulerButton /> : null}
          </>
        }
      />

      {pending.length ? (
        <Card className="mb-3 border-warn/40">
          <CardHeader title="Awaiting approval" description={can("run.approve") ? "Review and approve or reject. You can't approve runs you requested." : "An admin must approve these runs before they execute."} />
          <ul>
            {pending.map((r) => (
              <li key={r.id} className="border-b border-line last:border-0">
                <Link href={`/automation/runs/${r.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-surface-2">
                  <span className="text-[13px] font-medium">{r.workflowName}</span>
                  <span className="text-xs text-muted">requested by {r.requestedByName} · {relativeTime(r.createdAt, now)}</span>
                  {typeof (r.context.input as Record<string, string> | undefined)?.fullName === "string" ? (
                    <span className="text-xs text-fg-2">for {(r.context.input as Record<string, string>).fullName}</span>
                  ) : null}
                  <span className="ml-auto"><RunStatusBadge status={r.status} /></span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <Table>
          <thead>
            <tr>
              <Th>Workflow</Th>
              <Th>Trigger</Th>
              <Th className="hidden lg:table-cell">Steps</Th>
              <Th className="hidden md:table-cell">Success · 30d</Th>
              <Th className="hidden md:table-cell">Last run</Th>
              <Th className="text-right">Enabled</Th>
            </tr>
          </thead>
          <tbody>
            {workflows.map((w) => {
              const s = stats.get(w.id);
              const Icon = TRIGGER_ICON[w.trigger.type];
              const simulated = w.steps.filter((st) => ACTIONS[st.action]?.kind === "simulated").length;
              return (
                <tr key={w.id} className="hover:bg-surface-2">
                  <Td className="max-w-md">
                    <Link href={`/automation/${w.key}`} className="font-medium hover:text-accent">{w.name}</Link>
                    <span className="mt-0.5 flex flex-wrap gap-1">
                      <Badge>{w.category}</Badge>
                      {w.requiresApproval ? <Badge tone="warn">Approval required</Badge> : null}
                    </span>
                  </Td>
                  <Td className="text-fg-2">
                    <span className="inline-flex items-center gap-1.5 text-[13px]"><Icon className="size-3.5 text-muted" aria-hidden />{triggerLabel(w.trigger)}</span>
                  </Td>
                  <Td className="hidden text-xs text-fg-2 lg:table-cell">
                    {w.steps.length} steps{simulated ? <span className="text-sim"> · {simulated} simulated</span> : null}
                  </Td>
                  <Td className="hidden tabular md:table-cell">{s && s.total ? `${formatPercent(s.ok / s.total)} of ${s.total}` : <span className="text-muted">—</span>}</Td>
                  <Td className="hidden text-xs text-muted md:table-cell">{s?.last ? relativeTime(s.last, now) : "Never"}</Td>
                  <Td className="text-right"><WorkflowToggle id={w.id} enabled={w.enabled} name={w.name} disabled={!can("workflow.manage")} /></Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>

      <Card className="mt-3">
        <CardHeader title="Recent runs" actions={<Link href="/automation/runs" className="text-xs text-accent hover:underline">View all</Link>} />
        {recent.length ? (
          <ul>
            {recent.map((r) => (
              <li key={r.id} className="border-b border-line last:border-0">
                <Link href={`/automation/runs/${r.id}`} className="flex items-center gap-3 px-4 py-2 text-[13px] hover:bg-surface-2">
                  <RunStatusBadge status={r.status} />
                  <span className="min-w-0 flex-1 truncate">{r.workflowName}</span>
                  <span className="hidden text-xs text-muted sm:inline">{r.triggerType} · {r.requestedByName}</span>
                  <span className="text-xs text-muted">{relativeTime(r.createdAt, now)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No runs yet" />
        )}
      </Card>
    </>
  );
}
