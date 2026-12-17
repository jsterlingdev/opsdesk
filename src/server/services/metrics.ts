import "server-only";
import { isOpenStatus } from "@/lib/labels";
import { slaState } from "@/lib/sla";
import type { AssetHealth, Ticket, TicketCategory, TicketPriority } from "@/lib/types";
import { nowOf, type ServiceContext } from "@/server/context";

const DAY = 86_400_000;

export interface DashboardMetrics {
  generatedAt: string;
  tickets: {
    open: number;
    unassigned: number;
    resolved30d: number;
    created30d: number;
    openByPriority: Record<TicketPriority, number>;
    openByCategory: { category: TicketCategory; count: number }[];
    breachedOpen: number;
    atRiskOpen: number;
    avgResolutionMs30d: number | null;
    avgFirstResponseMs30d: number | null;
    slaCompliance30d: number | null;
    slaCompliancePrev30d: number | null;
  };
  devices: {
    managed: number;
    byHealth: Record<AssetHealth, number>;
    openAlerts: number;
    criticalAlerts: number;
    warrantyExpiring90d: number;
  };
  automation: {
    runs30d: number;
    succeeded30d: number;
    failed30d: number;
    successRate30d: number | null;
    pendingApprovals: number;
  };
  trend: { date: string; created: number; resolved: number }[];
  resolutionTrend: { week: string; avgHours: number | null; compliance: number | null }[];
  activity: { id: string; at: string; actor: string; action: string; entityType: string; entityId: string | null; summary: string }[];
}

function avg(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

function compliance(resolved: Ticket[]): number | null {
  if (!resolved.length) return null;
  return resolved.filter((t) => slaState(t) === "met").length / resolved.length;
}

const ACTION_TEXT: Record<string, string> = {
  "ticket.create": "created a ticket",
  "ticket.update": "updated a ticket",
  "ticket.comment": "commented on a ticket",
  "ticket.kb_link": "linked a KB article",
  "kb.create": "published a KB article",
  "kb.update": "edited a KB article",
  "asset.create": "added an asset",
  "asset.update": "updated an asset",
  "asset.import": "imported assets from CSV",
  "asset.maintenance": "logged maintenance",
  "diagnostic.import": "imported a diagnostic report",
  "workflow.request": "requested a workflow run",
  "workflow.approve": "approved a workflow run",
  "workflow.reject": "rejected a workflow run",
  "workflow.run": "ran a workflow",
  "workflow.toggle": "changed a workflow",
  "ai.assistant": "asked the AI assistant",
  "ai.ticket": "used AI assist on a ticket",
  "kb.delete": "deleted a KB article",
  "workflow.failed": "had a workflow run fail",
  "workflow.retry": "retried a workflow run",
};

export async function getDashboardMetrics(ctx: ServiceContext): Promise<DashboardMetrics> {
  const now = nowOf(ctx);
  const t = now.getTime();
  const since90 = new Date(t - 90 * DAY).toISOString();
  const since30 = t - 30 * DAY;
  const since60 = t - 60 * DAY;

  const [recent, openTickets, assets, alerts, runs, auditRows] = await Promise.all([
    ctx.store.tickets.list({ where: { createdAt: { gte: since90 } }, limit: 20_000 }),
    ctx.store.tickets.list({ where: { status: { in: ["new", "open", "in_progress", "pending"] } }, limit: 20_000 }),
    ctx.store.assets.list({ limit: 20_000 }),
    ctx.store.alerts.list({ where: { resolvedAt: { isNull: true } }, limit: 5000 }),
    ctx.store.workflowRuns.list({ where: { createdAt: { gte: new Date(since30).toISOString() } }, limit: 10_000 }),
    ctx.store.auditLog.list({ orderBy: [{ field: "createdAt", dir: "desc" }], limit: 60 }).then((rows) => rows.filter((r) => r.action in ACTION_TEXT).slice(0, 12)),
  ]);

  const inWindow = (iso: string | null, from: number, to = t) => !!iso && new Date(iso).getTime() >= from && new Date(iso).getTime() < to;
  const resolved30 = recent.filter((x) => inWindow(x.resolvedAt, since30));
  const resolvedPrev = recent.filter((x) => inWindow(x.resolvedAt, since60, since30));

  const openByPriority: Record<TicketPriority, number> = { low: 0, medium: 0, high: 0, critical: 0 };
  const byCat = new Map<TicketCategory, number>();
  let breachedOpen = 0;
  let atRiskOpen = 0;
  for (const tk of openTickets) {
    openByPriority[tk.priority]++;
    byCat.set(tk.category, (byCat.get(tk.category) ?? 0) + 1);
    const s = slaState(tk, now);
    if (s === "breached") breachedOpen++;
    if (s === "at_risk") atRiskOpen++;
  }

  const active = assets.filter((a) => a.status !== "retired");
  const byHealth: Record<AssetHealth, number> = { healthy: 0, warning: 0, critical: 0, unknown: 0 };
  for (const a of active) byHealth[a.health]++;

  const finished = runs.filter((r) => !r.dryRun && (r.status === "succeeded" || r.status === "failed"));
  const succeeded = finished.filter((r) => r.status === "succeeded").length;
  const pendingApprovals = await ctx.store.workflowRuns.count({ where: { status: "pending_approval" } });

  const trend: DashboardMetrics["trend"] = [];
  for (let i = 29; i >= 0; i--) {
    const dayStart = new Date(t - i * DAY);
    dayStart.setUTCHours(0, 0, 0, 0);
    const s = dayStart.getTime();
    const e = s + DAY;
    trend.push({
      date: dayStart.toISOString().slice(0, 10),
      created: recent.filter((x) => inWindow(x.createdAt, s, e)).length,
      resolved: recent.filter((x) => inWindow(x.resolvedAt, s, e)).length,
    });
  }

  const resolutionTrend: DashboardMetrics["resolutionTrend"] = [];
  for (let w = 7; w >= 0; w--) {
    const s = t - (w + 1) * 7 * DAY;
    const e = t - w * 7 * DAY;
    const res = recent.filter((x) => inWindow(x.resolvedAt, s, e));
    const a = avg(res.map((x) => new Date(x.resolvedAt!).getTime() - new Date(x.createdAt).getTime()));
    resolutionTrend.push({ week: new Date(s).toISOString().slice(0, 10), avgHours: a === null ? null : Math.round((a / 3_600_000) * 10) / 10, compliance: compliance(res) });
  }

  const actorIds = [...new Set(auditRows.map((a) => a.actorId).filter(Boolean))] as string[];
  const actors = actorIds.length ? await ctx.store.profiles.list({ where: { id: { in: actorIds } } }) : [];
  const actorName = new Map(actors.map((p) => [p.id, p.fullName]));

  return {
    generatedAt: now.toISOString(),
    tickets: {
      open: openTickets.length,
      unassigned: openTickets.filter((x) => !x.assigneeId).length,
      resolved30d: resolved30.length,
      created30d: recent.filter((x) => inWindow(x.createdAt, since30)).length,
      openByPriority,
      openByCategory: [...byCat].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count),
      breachedOpen,
      atRiskOpen,
      avgResolutionMs30d: avg(resolved30.map((x) => new Date(x.resolvedAt!).getTime() - new Date(x.createdAt).getTime())),
      avgFirstResponseMs30d: avg(
        recent.filter((x) => x.firstResponseAt && inWindow(x.createdAt, since30)).map((x) => new Date(x.firstResponseAt!).getTime() - new Date(x.createdAt).getTime()),
      ),
      slaCompliance30d: compliance(resolved30),
      slaCompliancePrev30d: compliance(resolvedPrev),
    },
    devices: {
      managed: active.length,
      byHealth,
      openAlerts: alerts.length,
      criticalAlerts: alerts.filter((a) => a.severity === "critical").length,
      warrantyExpiring90d: active.filter((a) => a.warrantyExpires && new Date(a.warrantyExpires).getTime() - t < 90 * DAY && new Date(a.warrantyExpires).getTime() > t).length,
    },
    automation: {
      runs30d: finished.length,
      succeeded30d: succeeded,
      failed30d: finished.length - succeeded,
      successRate30d: finished.length ? succeeded / finished.length : null,
      pendingApprovals,
    },
    trend,
    resolutionTrend,
    activity: auditRows.map((a) => ({
      id: a.id,
      at: a.createdAt,
      actor: a.actorId ? (actorName.get(a.actorId) ?? a.actorEmail) : "Automation",
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId,
      summary: ACTION_TEXT[a.action] ?? a.action,
    })),
  };
}

