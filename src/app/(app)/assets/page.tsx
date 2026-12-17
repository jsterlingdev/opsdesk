import { Boxes, Download, Upload } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterBar } from "@/components/filter-bar";
import { HealthBadge } from "@/components/status";
import { Badge, ButtonLink, Card, EmptyState, PageHeader, Table, Td, Th, buttonClass } from "@/components/ui/primitives";
import { formatDate, relativeTime } from "@/lib/format";
import { ASSET_STATUS_LABEL, ASSET_TYPE_LABEL, HEALTH_LABEL } from "@/lib/labels";
import { assetQuerySchema } from "@/lib/schemas";
import { ASSET_HEALTH, ASSET_STATUSES, ASSET_TYPES } from "@/lib/types";
import { requirePageUser } from "@/server/auth/page";
import { flatParams } from "@/server/page-helpers";
import { listAssets } from "@/server/services/assets";

export const metadata: Metadata = { title: "Assets" };

export default async function AssetsPage({ searchParams }: PageProps<"/assets">) {
  const { ctx, can } = await requirePageUser();
  const params = flatParams(await searchParams);
  const q = assetQuerySchema.safeParse(params);
  const assets = await listAssets(ctx, q.success ? q.data : {});
  const now = new Date();
  const soon = now.getTime() + 90 * 86_400_000;

  return (
    <>
      <PageHeader
        title="Assets"
        description="Hardware inventory. Health comes from the latest diagnostic report; warranty and ownership from inventory records."
        actions={
          <>
            <a href="/api/v1/assets/export" className={buttonClass("secondary")} download>
              <Download className="size-3.5" aria-hidden /> Export CSV
            </a>
            {can("asset.write") ? (
              <>
                <ButtonLink href="/assets/import">
                  <Upload className="size-3.5" aria-hidden /> Import CSV
                </ButtonLink>
                <ButtonLink href="/assets/new" variant="primary">New asset</ButtonLink>
              </>
            ) : null}
          </>
        }
      />
      <Card>
        <div className="border-b border-line p-3">
          <FilterBar
            values={params}
            searchPlaceholder="Search name, owner, model, serial"
            filters={[
              { name: "type", label: "All types", options: ASSET_TYPES.map((v) => ({ value: v, label: ASSET_TYPE_LABEL[v] })) },
              { name: "health", label: "Any health", options: ASSET_HEALTH.map((v) => ({ value: v, label: HEALTH_LABEL[v] })) },
              { name: "status", label: "Any status", options: ASSET_STATUSES.map((v) => ({ value: v, label: ASSET_STATUS_LABEL[v] })) },
            ]}
          />
        </div>
        {assets.length ? (
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Type</Th>
                <Th>Health</Th>
                <Th className="hidden md:table-cell">Owner</Th>
                <Th className="hidden lg:table-cell">Model</Th>
                <Th className="hidden xl:table-cell">OS</Th>
                <Th className="hidden lg:table-cell">Warranty</Th>
                <Th className="hidden md:table-cell">Last seen</Th>
              </tr>
            </thead>
            <tbody>
              {assets.map((a) => {
                const expiring = a.warrantyExpires && new Date(a.warrantyExpires).getTime() < soon;
                return (
                  <tr key={a.id} className="hover:bg-surface-2">
                    <Td>
                      <Link href={`/assets/${a.id}`} className="font-mono text-[12.5px] font-medium hover:text-accent">
                        {a.name}
                      </Link>
                      {a.status !== "active" ? <Badge className="ml-2">{ASSET_STATUS_LABEL[a.status]}</Badge> : null}
                    </Td>
                    <Td className="text-fg-2">{ASSET_TYPE_LABEL[a.type]}</Td>
                    <Td><HealthBadge health={a.health} /></Td>
                    <Td className="hidden text-fg-2 md:table-cell">{a.ownerName ?? <span className="text-muted">{a.location ?? "—"}</span>}</Td>
                    <Td className="hidden text-fg-2 lg:table-cell">{[a.manufacturer, a.model].filter(Boolean).join(" ") || "—"}</Td>
                    <Td className="hidden max-w-56 truncate text-fg-2 xl:table-cell">{a.os ?? "—"}</Td>
                    <Td className="hidden lg:table-cell">
                      <span className={expiring ? "text-warn" : "text-fg-2"}>{formatDate(a.warrantyExpires)}</span>
                    </Td>
                    <Td className="hidden text-xs text-muted md:table-cell">{relativeTime(a.lastSeenAt, now)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        ) : (
          <EmptyState icon={<Boxes className="size-6" />} title="No assets match" description="Clear filters, or import an inventory CSV." />
        )}
        <p className="border-t border-line px-3 py-2.5 text-xs text-muted tabular">{assets.length} assets</p>
      </Card>
    </>
  );
}
