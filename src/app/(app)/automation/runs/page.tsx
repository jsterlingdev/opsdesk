import { History } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterBar } from "@/components/filter-bar";
import { RunStatusBadge } from "@/components/status";
import { Badge, Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { formatDateTime, formatDuration, relativeTime } from "@/lib/format";
import { RUN_STATUS_LABEL } from "@/lib/labels";
import { runQuerySchema } from "@/lib/schemas";
import { RUN_STATUSES } from "@/lib/types";
import { requirePageUser } from "@/server/auth/page";
import { flatParams } from "@/server/page-helpers";

export const metadata: Metadata = { title: "Run history" };

export default async function RunsPage({ searchParams }: PageProps<"/automation/runs">) {
  const { ctx } = await requirePageUser();
  const params = flatParams(await searchParams);
  const parsed = runQuerySchema.safeParse(params);
  const q = parsed.success ? parsed.data : {};
  const showDry = params.dry === "1";
  const [runs, workflows] = await Promise.all([
    ctx.store.workflowRuns.list({
      where: { ...(q.workflowId ? { workflowId: q.workflowId } : {}), ...(q.status ? { status: q.status } : {}), ...(showDry ? {} : { dryRun: false }) },
      orderBy: [{ field: "createdAt", dir: "desc" }],
      limit: 200,
    }),
    ctx.store.workflows.list({ orderBy: [{ field: "name", dir: "asc" }] }),
  ]);
  const now = new Date();

  return (
    <>
      <PageHeader title="Run history" breadcrumb={<Link href="/automation" className="hover:text-fg">Automation</Link>} description="Every workflow run, with its trigger, requester, approval and outcome. Latest 200 shown." />
      <Card>
        <div className="border-b border-line p-3">
          <FilterBar
            values={params}
            filters={[
              { name: "workflowId", label: "All workflows", options: workflows.map((w) => ({ value: w.id, label: w.name })) },
              { name: "status", label: "Any status", options: RUN_STATUSES.map((s) => ({ value: s, label: RUN_STATUS_LABEL[s] })) },
              { name: "dry", label: "Hide dry runs", options: [{ value: "1", label: "Include dry runs" }] },
            ]}
          />
        </div>
        {runs.length ? (
          <Table>
            <thead>
              <tr>
                <Th>Status</Th>
                <Th>Workflow</Th>
                <Th className="hidden md:table-cell">Trigger</Th>
                <Th className="hidden md:table-cell">Requested by</Th>
                <Th className="hidden lg:table-cell">Duration</Th>
                <Th>Created</Th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="hover:bg-surface-2">
                  <Td>
                    <span className="flex items-center gap-1.5">
                      <RunStatusBadge status={r.status} />
                      {r.dryRun ? <Badge>Dry run</Badge> : null}
                      {r.attempt > 1 ? <Badge tone="info">Retry #{r.attempt}</Badge> : null}
                    </span>
                  </Td>
                  <Td>
                    <Link href={`/automation/runs/${r.id}`} className="font-medium hover:text-accent">{r.workflowName}</Link>
                    {r.error ? <span className="block max-w-md truncate text-xs text-bad">{r.error}</span> : null}
                  </Td>
                  <Td className="hidden text-fg-2 capitalize md:table-cell">{r.triggerType}</Td>
                  <Td className="hidden text-fg-2 md:table-cell">{r.requestedByName}</Td>
                  <Td className="hidden text-xs text-fg-2 tabular lg:table-cell">
                    {r.startedAt && r.finishedAt ? formatDuration(new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime()).replace(/^0m$/, "<1m") : "—"}
                  </Td>
                  <Td className="text-xs whitespace-nowrap text-muted" title={formatDateTime(r.createdAt)}>{relativeTime(r.createdAt, now)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <EmptyState icon={<History className="size-6" />} title="No runs match" />
        )}
      </Card>
    </>
  );
}
