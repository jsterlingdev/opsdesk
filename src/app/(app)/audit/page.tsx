import { ScrollText } from "lucide-react";
import type { Metadata } from "next";
import { FilterBar } from "@/components/filter-bar";
import { NoAccess } from "@/components/no-access";
import { Pagination } from "@/components/pagination";
import { Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/format";
import { auditQuerySchema } from "@/lib/schemas";
import { requirePageUser } from "@/server/auth/page";
import { flatParams } from "@/server/page-helpers";
import { listAudit } from "@/server/services/audit";

export const metadata: Metadata = { title: "Audit log" };

const ENTITY_TYPES = ["ticket", "kb_article", "asset", "workflow", "workflow_run", "assistant", "session", "system"];

export default async function AuditPage({ searchParams }: PageProps<"/audit">) {
  const { ctx, can } = await requirePageUser();
  if (!can("audit.read")) return <NoAccess what="the audit log" />;
  const params = flatParams(await searchParams);
  const q = auditQuerySchema.safeParse(params);
  const query = q.success ? q.data : auditQuerySchema.parse({});
  const res = await listAudit(ctx, query);

  return (
    <>
      <PageHeader title="Audit log" description="Append-only record of every change and every AI request. Entries cannot be edited or deleted, including by admins." />
      <Card>
        <div className="border-b border-line p-3">
          <FilterBar values={params} filters={[{ name: "entityType", label: "All entities", options: ENTITY_TYPES.map((e) => ({ value: e, label: e.replace("_", " ") })) }]} />
        </div>
        {res.items.length ? (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Time (UTC)</Th>
                  <Th>Actor</Th>
                  <Th>Action</Th>
                  <Th className="hidden md:table-cell">Entity</Th>
                  <Th className="hidden lg:table-cell">Details</Th>
                </tr>
              </thead>
              <tbody>
                {res.items.map((a) => (
                  <tr key={a.id}>
                    <Td className="text-xs whitespace-nowrap text-fg-2 tabular">{formatDateTime(a.createdAt)}</Td>
                    <Td className="text-[13px]">{a.actorEmail}</Td>
                    <Td><code className="font-mono text-[12px]">{a.action}</code></Td>
                    <Td className="hidden text-xs text-fg-2 md:table-cell">
                      {a.entityType}
                      {a.entityId ? <span className="block font-mono text-[11px] text-muted">{a.entityId.slice(0, 8)}…</span> : null}
                    </Td>
                    <Td className="hidden max-w-md truncate font-mono text-[11px] text-muted lg:table-cell" title={JSON.stringify(a.metadata)}>
                      {Object.keys(a.metadata).length ? JSON.stringify(a.metadata) : "—"}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={res.page} pageSize={res.pageSize} total={res.total} params={params} basePath="/audit" />
          </>
        ) : (
          <EmptyState icon={<ScrollText className="size-6" />} title="No audit entries" />
        )}
      </Card>
    </>
  );
}
