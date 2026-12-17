import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HealthBadge, StatusBadge } from "@/components/status";
import { Badge, ButtonLink, Card, CardHeader, DescriptionList, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { cn, formatDate, formatDateTime, relativeTime, ticketRef } from "@/lib/format";
import { ASSET_STATUS_LABEL, ASSET_TYPE_LABEL } from "@/lib/labels";
import { requirePageUser } from "@/server/auth/page";
import { isUuid, orNotFound } from "@/server/page-helpers";
import { getAssetDetail } from "@/server/services/assets";
import { MaintenanceForm } from "./maintenance-form";

export const metadata: Metadata = { title: "Asset" };

export default async function AssetDetailPage({ params }: PageProps<"/assets/[id]">) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { ctx, can } = await requirePageUser();
  const { asset, software, maintenance, diagnostics, alerts, tickets } = await orNotFound(() => getAssetDetail(ctx, id));
  const now = new Date();
  const latest = diagnostics[0];
  const usedPct = asset.storageGb && asset.storageFreeGb !== null ? 1 - asset.storageFreeGb / asset.storageGb : null;
  const openAlerts = alerts.filter((a) => !a.resolvedAt);

  return (
    <>
      <PageHeader
        breadcrumb={<Link href="/assets" className="hover:text-fg">Assets</Link>}
        title={<span className="font-mono">{asset.name}</span>}
        description={
          <span className="flex flex-wrap items-center gap-1.5 pt-1">
            <HealthBadge health={asset.health} />
            <Badge>{ASSET_TYPE_LABEL[asset.type]}</Badge>
            <Badge>{ASSET_STATUS_LABEL[asset.status]}</Badge>
            <span className="ml-1 text-xs text-muted">Last seen {relativeTime(asset.lastSeenAt, now)}</span>
          </span>
        }
        actions={
          <>
            {can("ai.use") && latest ? <ButtonLink href={`/assistant?diagnostic=${latest.id}`}>Ask AI about this device</ButtonLink> : null}
            {can("asset.write") ? <ButtonLink href={`/assets/${asset.id}/edit`}>Edit</ButtonLink> : null}
          </>
        }
      />
      <div className="grid gap-3 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-3 xl:col-span-2">
          <Card>
            <CardHeader title="Latest diagnostic" description={latest ? `Collected ${formatDateTime(latest.collectedAt)}` : "No report imported yet"} actions={latest ? <span className={cn("text-lg font-semibold tabular", latest.healthScore >= 80 ? "text-ok" : latest.healthScore >= 60 ? "text-warn" : "text-bad")}>{latest.healthScore}<span className="text-xs font-normal text-muted">/100</span></span> : null} />
            {latest ? (
              latest.findings.length ? (
                <ul className="px-4 py-2">
                  {latest.findings.map((f) => (
                    <li key={f.code} className="flex items-start gap-2 py-1.5 text-[13px]">
                      <AlertTriangle className={cn("mt-0.5 size-4 shrink-0", f.severity === "critical" ? "text-bad" : f.severity === "warning" ? "text-warn" : "text-info")} aria-hidden />
                      <span className="text-fg-2">{f.message}</span>
                      <code className="ml-auto shrink-0 font-mono text-[11px] text-muted">{f.code}</code>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex items-center gap-2 px-4 py-3 text-[13px] text-ok"><CheckCircle2 className="size-4" aria-hidden />No problems found.</p>
              )
            ) : (
              <EmptyState title="No diagnostics yet" description="Run the OpsDesk diagnostic utility on this device and import the JSON report." action={<ButtonLink href="/diagnostics" size="sm">Import a report</ButtonLink>} />
            )}
          </Card>

          <Card>
            <CardHeader title="Alerts" description={`${openAlerts.length} open`} />
            {alerts.length ? (
              <ul>
                {alerts.slice(0, 10).map((a) => (
                  <li key={a.id} className="flex items-start gap-2.5 border-b border-line px-4 py-2.5 text-[13px] last:border-0">
                    <AlertTriangle className={cn("mt-0.5 size-4 shrink-0", a.resolvedAt ? "text-muted" : a.severity === "critical" ? "text-bad" : "text-warn")} aria-hidden />
                    <span className={cn("min-w-0 flex-1", a.resolvedAt && "text-muted line-through decoration-line-strong")}>{a.message}</span>
                    <span className="shrink-0 text-xs text-muted">{a.resolvedAt ? `Resolved ${relativeTime(a.resolvedAt, now)}` : relativeTime(a.createdAt, now)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-3 text-xs text-muted">No alerts recorded.</p>
            )}
          </Card>

          <Card>
            <CardHeader title="Tickets" description={`${tickets.length} linked`} />
            {tickets.length ? (
              <ul>
                {tickets.map((t) => (
                  <li key={t.id} className="border-b border-line last:border-0">
                    <Link href={`/tickets/${t.id}`} className="flex items-center gap-3 px-4 py-2 text-[13px] hover:bg-surface-2">
                      <span className="w-16 shrink-0 font-mono text-xs text-muted">{ticketRef(t.number)}</span>
                      <span className="min-w-0 flex-1 truncate">{t.title}</span>
                      <StatusBadge status={t.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-3 text-xs text-muted">No tickets reference this device.</p>
            )}
          </Card>

          <Card>
            <CardHeader title="Installed software" description={software.length ? `${software.length} packages from the latest inventory` : undefined} />
            {software.length ? (
              <div className="max-h-96 overflow-y-auto">
                <Table>
                  <thead>
                    <tr><Th>Name</Th><Th>Version</Th><Th className="hidden md:table-cell">Publisher</Th></tr>
                  </thead>
                  <tbody>
                    {software.map((s) => (
                      <tr key={s.id}>
                        <Td>{s.name}</Td>
                        <Td className="font-mono text-xs text-fg-2">{s.version ?? "—"}</Td>
                        <Td className="hidden text-fg-2 md:table-cell">{s.publisher ?? "—"}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            ) : (
              <p className="px-4 py-3 text-xs text-muted">No software inventory. The diagnostic tool collects it only with --include-software.</p>
            )}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <Card>
            <CardHeader title="Specifications" />
            <div className="p-4">
              <DescriptionList
                items={[
                  ["Manufacturer", asset.manufacturer],
                  ["Model", asset.model],
                  ["Serial", asset.serialNumber ? <span className="font-mono text-xs">{asset.serialNumber}</span> : null],
                  ["OS", asset.os],
                  ["CPU", asset.cpu],
                  ["Memory", asset.ramGb ? `${asset.ramGb} GB` : null],
                  [
                    "Storage",
                    asset.storageGb ? (
                      <span>
                        {asset.storageFreeGb ?? "?"} GB free of {asset.storageGb} GB
                        {usedPct !== null ? (
                          <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-3">
                            <span className={cn("block h-full", usedPct > 0.9 ? "bg-bad" : usedPct > 0.85 ? "bg-warn" : "bg-accent")} style={{ width: `${Math.min(100, usedPct * 100)}%` }} />
                          </span>
                        ) : null}
                      </span>
                    ) : null,
                  ],
                ]}
              />
            </div>
          </Card>
          <Card>
            <CardHeader title="Ownership & lifecycle" />
            <div className="p-4">
              <DescriptionList
                items={[
                  ["Owner", asset.ownerName],
                  ["Email", asset.ownerEmail],
                  ["Location", asset.location],
                  ["Purchased", formatDate(asset.purchasedAt)],
                  ["Warranty", formatDate(asset.warrantyExpires)],
                ]}
              />
            </div>
          </Card>
          <Card>
            <CardHeader title="Maintenance" description={`${maintenance.length} record${maintenance.length === 1 ? "" : "s"}`} />
            {maintenance.length ? (
              <ol className="px-4 py-2">
                {maintenance.map((m) => (
                  <li key={m.id} className="border-b border-line py-2 text-[13px] last:border-0">
                    <p className="font-medium">{m.kind}</p>
                    <p className="text-fg-2">{m.notes}</p>
                    <p className="text-[11px] text-muted">{formatDate(m.performedAt)} · {m.performedBy}</p>
                  </li>
                ))}
              </ol>
            ) : null}
            {can("asset.write") ? <MaintenanceForm assetId={asset.id} /> : null}
          </Card>
          {diagnostics.length > 1 ? (
            <Card>
              <CardHeader title="Health history" />
              <ul className="px-4 py-2">
                {diagnostics.map((d) => (
                  <li key={d.id} className="flex items-center justify-between py-1 text-[13px]">
                    <span className="text-fg-2">{formatDateTime(d.collectedAt)}</span>
                    <span className={cn("font-medium tabular", d.healthScore >= 80 ? "text-ok" : d.healthScore >= 60 ? "text-warn" : "text-bad")}>{d.healthScore}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
