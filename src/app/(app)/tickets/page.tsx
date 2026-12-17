import { Inbox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterBar } from "@/components/filter-bar";
import { Pagination } from "@/components/pagination";
import { PriorityBadge, SlaBadge, StatusBadge } from "@/components/status";
import { ButtonLink, Card, EmptyState, Notice, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { relativeTime, ticketRef } from "@/lib/format";
import { CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL } from "@/lib/labels";
import { ticketQuerySchema } from "@/lib/schemas";
import { TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUSES } from "@/lib/types";
import { requirePageUser } from "@/server/auth/page";
import { flatParams } from "@/server/page-helpers";
import { listTickets } from "@/server/services/tickets";

export const metadata: Metadata = { title: "Tickets" };

const opts = <T extends string>(values: readonly T[], labels: Record<T, string>) => values.map((v) => ({ value: v, label: labels[v] }));

export default async function TicketsPage({ searchParams }: PageProps<"/tickets">) {
  const { ctx, user, can } = await requirePageUser();
  const params = flatParams(await searchParams);
  const parsed = ticketQuerySchema.safeParse(params);
  const query = parsed.success ? parsed.data : ticketQuerySchema.parse({});
  const [result, staff] = await Promise.all([listTickets(ctx, query, user.id), ctx.store.profiles.list({ where: { role: { in: ["technician", "admin"] } } })]);
  const staffName = new Map(staff.map((s) => [s.id, s.fullName]));
  const now = new Date();

  return (
    <>
      <PageHeader
        title="Tickets"
        description="Incidents and service requests from Northwind staff."
        actions={can("ticket.write") ? <ButtonLink href="/tickets/new" variant="primary">New ticket</ButtonLink> : null}
      />
      {!parsed.success ? <Notice tone="warn" className="mb-3">Some filters in the URL were invalid and were ignored.</Notice> : null}
      <Card>
        <div className="border-b border-line p-3">
          <FilterBar
            values={params}
            searchPlaceholder="Search title or description"
            filters={[
              { name: "status", label: "Any status", options: [{ value: "open_all", label: "All open" }, ...opts(TICKET_STATUSES, STATUS_LABEL)] },
              { name: "priority", label: "Any priority", options: opts(TICKET_PRIORITIES, PRIORITY_LABEL) },
              { name: "category", label: "Any category", options: opts(TICKET_CATEGORIES, CATEGORY_LABEL) },
              { name: "assignee", label: "Any assignee", options: [{ value: "me", label: "Assigned to me" }, { value: "unassigned", label: "Unassigned" }, ...staff.map((s) => ({ value: s.id, label: s.fullName }))] },
              { name: "sla", label: "Any SLA state", options: [{ value: "breached", label: "Breached" }, { value: "at_risk", label: "At risk" }, { value: "on_track", label: "On track" }] },
              { name: "sort", label: "Newest first", options: [{ value: "created_asc", label: "Oldest first" }, { value: "updated_desc", label: "Recently updated" }, { value: "priority", label: "Priority" }, { value: "sla", label: "SLA due soonest" }] },
            ]}
          />
        </div>
        {result.items.length ? (
          <>
            <Table>
              <thead>
                <tr>
                  <Th className="w-24">Ref</Th>
                  <Th>Title</Th>
                  <Th>Status</Th>
                  <Th>Priority</Th>
                  <Th className="hidden md:table-cell">Category</Th>
                  <Th className="hidden lg:table-cell">Assignee</Th>
                  <Th>SLA</Th>
                  <Th className="hidden xl:table-cell">Created</Th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((t) => (
                  <tr key={t.id} className="hover:bg-surface-2">
                    <Td className="font-mono text-xs text-muted">{ticketRef(t.number)}</Td>
                    <Td className="max-w-[28rem]">
                      <Link href={`/tickets/${t.id}`} className="block truncate font-medium hover:text-accent">
                        {t.title}
                      </Link>
                      <span className="block truncate text-xs text-muted">{t.requesterName}</span>
                    </Td>
                    <Td><StatusBadge status={t.status} /></Td>
                    <Td><PriorityBadge priority={t.priority} /></Td>
                    <Td className="hidden text-fg-2 md:table-cell">{CATEGORY_LABEL[t.category]}</Td>
                    <Td className="hidden text-fg-2 lg:table-cell">{t.assigneeId ? staffName.get(t.assigneeId) ?? "—" : <span className="text-muted">Unassigned</span>}</Td>
                    <Td><SlaBadge ticket={t} now={now} /></Td>
                    <Td className="hidden text-xs whitespace-nowrap text-muted xl:table-cell" title={t.createdAt}>{relativeTime(t.createdAt, now)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={result.page} pageSize={result.pageSize} total={result.total} params={params} basePath="/tickets" />
          </>
        ) : (
          <EmptyState icon={<Inbox className="size-6" />} title="No tickets match these filters" description="Try clearing a filter or searching for a different term." />
        )}
      </Card>
    </>
  );
}
