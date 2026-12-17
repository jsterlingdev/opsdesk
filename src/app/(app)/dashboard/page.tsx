import { AlertTriangle, ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CategoryChart, SlaTrendChart, VolumeChart } from "@/components/charts";
import { HealthBadge, PriorityBadge, SlaBadge } from "@/components/status";
import { ButtonLink, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { cn, formatDuration, formatPercent, relativeTime, ticketRef } from "@/lib/format";
import { CATEGORY_LABEL, OPEN_STATUSES } from "@/lib/labels";
import { slaState } from "@/lib/sla";
import type { AssetHealth } from "@/lib/types";
import { requirePageUser } from "@/server/auth/page";
import { getDashboardMetrics } from "@/server/services/metrics";

export const metadata: Metadata = { title: "Dashboard" };

function Kpi({ label, value, sub, delta, href }: { label: string; value: string; sub?: React.ReactNode; delta?: { value: number; goodWhenUp: boolean } | null; href?: string }) {
  const body = (
    <>
      <p className="text-xs text-muted">{label}</p>
      <div className="mt-1 flex items-baseline gap-2">
        <p className="text-2xl font-semibold tracking-tight tabular">{value}</p>
        {delta && Number.isFinite(delta.value) ? (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 text-xs font-medium tabular",
              Math.abs(delta.value) < 0.005 ? "text-muted" : delta.value > 0 === delta.goodWhenUp ? "text-ok" : "text-bad",
            )}
            title="Compared with the previous 30 days"
          >
            {Math.abs(delta.value) < 0.005 ? <Minus className="size-3" /> : delta.value > 0 ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
            {(Math.abs(delta.value) * 100).toFixed(1)} pts
          </span>
        ) : null}
      </div>
      {sub ? <p className="mt-1 text-xs text-muted">{sub}</p> : null}
    </>
  );
  return (
    <Card className="p-4">
      {href ? (
        <Link href={href} className="block rounded-sm">
          {body}
        </Link>
      ) : (
        body
      )}
    </Card>
  );
}

const HEALTH_ORDER: AssetHealth[] = ["healthy", "warning", "critical", "unknown"];
const HEALTH_BAR: Record<AssetHealth, string> = { healthy: "bg-ok", warning: "bg-warn", critical: "bg-bad", unknown: "bg-surface-3" };

export default async function DashboardPage() {
  const { ctx, user } = await requirePageUser();
  const now = new Date();
  const [m, openTickets, alerts] = await Promise.all([
    getDashboardMetrics(ctx),
    ctx.store.tickets.list({ where: { status: { in: [...OPEN_STATUSES] } }, orderBy: [{ field: "slaDueAt", dir: "asc" }], limit: 500 }),
    ctx.store.alerts.list({ where: { resolvedAt: { isNull: true } }, orderBy: [{ field: "createdAt", dir: "desc" }], limit: 6 }),
  ]);
  const attention = openTickets.filter((t) => ["breached", "at_risk"].includes(slaState(t, now))).slice(0, 7);
  const alertAssets = alerts.length ? await ctx.store.assets.list({ where: { id: { in: alerts.map((a) => a.assetId) } } }) : [];
  const assetName = new Map(alertAssets.map((a) => [a.id, a.name]));
  const t = m.tickets;
  const complianceDelta = t.slaCompliance30d !== null && t.slaCompliancePrev30d !== null ? { value: t.slaCompliance30d - t.slaCompliancePrev30d, goodWhenUp: true } : null;
  const totalDevices = HEALTH_ORDER.reduce((s, h) => s + m.devices.byHealth[h], 0) || 1;

  return (
    <>
      <PageHeader
        title="Operations overview"
        description={`Good to see you, ${user.fullName.split(" ")[0]}. Figures are calculated live from tickets, devices and workflow runs.`}
        actions={
          user.role !== "viewer" ? (
            <ButtonLink href="/tickets/new" variant="primary">
              New ticket
            </ButtonLink>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Open tickets" value={String(t.open)} sub={`${t.unassigned} unassigned`} href="/tickets?status=open_all" />
        <Kpi label="SLA compliance · 30d" value={formatPercent(t.slaCompliance30d, 1)} delta={complianceDelta} sub={`${t.resolved30d} resolved`} />
        <Kpi label="Breached · open" value={String(t.breachedOpen)} sub={`${t.atRiskOpen} at risk`} href="/tickets?status=open_all&sla=breached" />
        <Kpi label="Avg resolution · 30d" value={formatDuration(t.avgResolutionMs30d)} sub={`First response ${formatDuration(t.avgFirstResponseMs30d)}`} />
        <Kpi label="Device health" value={`${m.devices.byHealth.critical + m.devices.byHealth.warning}`} sub={`${m.devices.byHealth.critical} critical · ${m.devices.openAlerts} open alerts`} href="/assets?health=critical" />
        <Kpi label="Automation success · 30d" value={formatPercent(m.automation.successRate30d, 0)} sub={`${m.automation.runs30d} runs · ${m.automation.pendingApprovals} awaiting approval`} href="/automation" />
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Ticket volume" description="Created vs. resolved per day, last 30 days" />
          <div className="px-2 pt-3 pb-1">
            <VolumeChart data={m.trend} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Open tickets by category" description={`${t.open} open`} />
          <div className="px-3 py-3">
            {m.tickets.openByCategory.length ? (
              <CategoryChart data={m.tickets.openByCategory.map((c) => ({ label: CATEGORY_LABEL[c.category], count: c.count }))} />
            ) : (
              <EmptyState title="No open tickets" />
            )}
          </div>
        </Card>
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Needs attention"
            description="Open tickets that have breached or are close to their resolution target"
            actions={
              <Link href="/tickets?status=open_all&sort=sla" className="text-xs text-accent hover:underline">
                View all
              </Link>
            }
          />
          {attention.length ? (
            <ul>
              {attention.map((tk) => (
                <li key={tk.id} className="border-b border-line last:border-0">
                  <Link href={`/tickets/${tk.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                    <span className="w-16 shrink-0 font-mono text-xs text-muted">{ticketRef(tk.number)}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px]">{tk.title}</span>
                    <span className="hidden sm:inline-flex">
                      <PriorityBadge priority={tk.priority} />
                    </span>
                    <SlaBadge ticket={tk} now={now} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Nothing at risk" description="Every open ticket is inside its SLA window." />
          )}
        </Card>
        <Card>
          <CardHeader title="Weekly SLA performance" description="Resolved tickets, last 8 weeks" />
          <div className="px-2 pt-3 pb-1">
            <SlaTrendChart data={m.resolutionTrend} />
          </div>
        </Card>
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-3">
        <Card>
          <CardHeader title="Device fleet" description={`${m.devices.managed} managed devices`} actions={<Link href="/assets" className="text-xs text-accent hover:underline">Assets</Link>} />
          <div className="p-4">
            <div className="flex h-2 overflow-hidden rounded-full bg-surface-3" role="img" aria-label="Device health distribution">
              {HEALTH_ORDER.map((h) => (
                <div key={h} className={HEALTH_BAR[h]} style={{ width: `${(m.devices.byHealth[h] / totalDevices) * 100}%` }} />
              ))}
            </div>
            <ul className="mt-3 grid grid-cols-2 gap-2 text-[13px]">
              {HEALTH_ORDER.map((h) => (
                <li key={h} className="flex items-center justify-between rounded-md border border-line px-2.5 py-1.5">
                  <HealthBadge health={h} />
                  <span className="tabular">{m.devices.byHealth[h]}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">{m.devices.warrantyExpiring90d} warranties expire in the next 90 days.</p>
          </div>
        </Card>
        <Card>
          <CardHeader title="Open device alerts" description={`${m.devices.openAlerts} open · ${m.devices.criticalAlerts} critical`} />
          {alerts.length ? (
            <ul>
              {alerts.map((a) => (
                <li key={a.id} className="border-b border-line last:border-0">
                  <Link href={`/assets/${a.assetId}`} className="flex items-start gap-2.5 px-4 py-2.5 hover:bg-surface-2">
                    <AlertTriangle className={cn("mt-0.5 size-4 shrink-0", a.severity === "critical" ? "text-bad" : "text-warn")} aria-hidden />
                    <span className="min-w-0">
                      <span className="block text-[13px]">
                        <span className="font-medium">{assetName.get(a.assetId) ?? "Device"}</span> · {a.message}
                      </span>
                      <span className="text-[11px] text-muted">{relativeTime(a.createdAt, now)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No open alerts" />
          )}
        </Card>
        <Card>
          <CardHeader title="Recent activity" description="From the audit log" />
          {m.activity.length ? (
            <ul className="px-4 py-2">
              {m.activity.slice(0, 8).map((a) => (
                <li key={a.id} className="flex gap-2.5 py-1.5 text-[13px]">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-line-strong" aria-hidden />
                  <span className="min-w-0">
                    <span className="font-medium">{a.actor}</span> <span className="text-fg-2">{a.summary}</span>
                    <span className="block text-[11px] text-muted">{relativeTime(a.at, now)}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No recent activity" />
          )}
        </Card>
      </div>
    </>
  );
}
