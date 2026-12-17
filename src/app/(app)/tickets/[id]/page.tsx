import { Bot, Copy, Cpu, Lock, MessageSquare, Workflow } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HealthBadge, PriorityBadge, SlaBadge, StatusBadge } from "@/components/status";
import { Badge, Card, CardHeader, DescriptionList, PageHeader } from "@/components/ui/primitives";
import { cn, formatDateTime, formatDuration, initials, relativeTime, ticketRef } from "@/lib/format";
import { CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL } from "@/lib/labels";
import { SLA_POLICY } from "@/lib/sla";
import { TICKET_STATUSES, type TicketCategory, type TicketComment, type TicketEvent, type TicketPriority, type TicketStatus } from "@/lib/types";
import { requirePageUser } from "@/server/auth/page";
import { isUuid, orNotFound } from "@/server/page-helpers";
import { retrieveArticles } from "@/server/services/kb";
import { canTransition, findDuplicates, getTicketDetail } from "@/server/services/tickets";
import { AiPanel } from "./ai-panel";
import { CommentForm } from "./comment-form";
import { KbLinks } from "./kb-links";
import { ReplyDraftProvider } from "./reply-draft";
import { TicketProperties } from "./ticket-properties";

export const metadata: Metadata = { title: "Ticket" };

function eventText(e: TicketEvent): string {
  const d = e.data as Record<string, string | number | null | undefined>;
  switch (e.type) {
    case "created":
      return d.source === "automation" ? "created this ticket from a workflow" : "created this ticket";
    case "status_changed":
      return `changed status from ${STATUS_LABEL[d.from as TicketStatus] ?? d.from} to ${STATUS_LABEL[d.to as TicketStatus] ?? d.to}`;
    case "priority_changed":
      return `changed priority from ${PRIORITY_LABEL[d.from as TicketPriority]} to ${PRIORITY_LABEL[d.to as TicketPriority]}`;
    case "category_changed":
      return `changed category to ${CATEGORY_LABEL[d.to as TicketCategory]}`;
    case "assigned":
      return d.assigneeName ? `assigned the ticket to ${d.assigneeName}` : "unassigned the ticket";
    case "kb_linked":
      return `linked “${d.title}”`;
    case "kb_unlinked":
      return "unlinked a KB article";
    case "ai_triaged":
      return `AI triage suggested ${CATEGORY_LABEL[d.category as TicketCategory]} / ${PRIORITY_LABEL[d.priority as TicketPriority]} (${Math.round(Number(d.confidence) * 100)}% confidence)`;
    case "automation":
      return `workflow “${d.workflow}”: ${d.action}`;
    case "escalated":
      return d.from === d.to ? `escalated (${d.reason})` : `escalated priority to ${PRIORITY_LABEL[d.to as TicketPriority]} (${d.reason})`;
    default:
      return e.type;
  }
}

type Entry = { kind: "comment"; at: string; c: TicketComment } | { kind: "event"; at: string; e: TicketEvent };

export default async function TicketDetailPage({ params }: PageProps<"/tickets/[id]">) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { ctx, can } = await requirePageUser();
  const detail = await orNotFound(() => getTicketDetail(ctx, id));
  const { ticket, comments, events, articles, asset } = detail;
  const editable = can("ticket.write");
  const [staff, assets, dupes, suggested] = await Promise.all([
    ctx.store.profiles.list({ where: { role: { in: ["technician", "admin"] } }, orderBy: [{ field: "fullName", dir: "asc" }] }),
    editable ? ctx.store.assets.list({ orderBy: [{ field: "name", dir: "asc" }], limit: 2000 }) : Promise.resolve([]),
    findDuplicates(ctx, { title: ticket.title, description: ticket.description, excludeId: ticket.id }),
    retrieveArticles(ctx, `${ticket.title} ${ticket.description}`, 3),
  ]);
  const assignee = staff.find((s) => s.id === ticket.assigneeId);
  const now = new Date();

  const entries: Entry[] = [
    ...comments.map((c) => ({ kind: "comment" as const, at: c.createdAt, c })),
    ...events.filter((e) => e.type !== "commented").map((e) => ({ kind: "event" as const, at: e.createdAt, e })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const firstResponseMs = ticket.firstResponseAt ? new Date(ticket.firstResponseAt).getTime() - new Date(ticket.createdAt).getTime() : null;

  return (
    <ReplyDraftProvider>
      <PageHeader
        breadcrumb={
          <>
            <Link href="/tickets" className="hover:text-fg">Tickets</Link> / <span className="font-mono">{ticketRef(ticket.number)}</span>
          </>
        }
        title={ticket.title}
        description={
          <span className="flex flex-wrap items-center gap-1.5 pt-1">
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
            <Badge>{CATEGORY_LABEL[ticket.category]}</Badge>
            <SlaBadge ticket={ticket} now={now} />
            <span className="ml-1 text-xs text-muted">
              Opened {relativeTime(ticket.createdAt, now)} by {ticket.requesterName}
            </span>
          </span>
        }
      />

      <div className="grid gap-3 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-3 xl:col-span-2">
          <Card>
            <CardHeader title="Description" />
            <p className="px-4 py-3 text-[13px] leading-relaxed whitespace-pre-wrap text-fg-2">{ticket.description}</p>
            {ticket.resolutionNotes ? (
              <div className="mx-4 mb-4 rounded-md border border-ok/30 bg-ok-soft px-3 py-2 text-[13px]">
                <p className="font-medium text-ok">Resolution</p>
                <p className="mt-0.5 whitespace-pre-wrap text-fg-2">{ticket.resolutionNotes}</p>
              </div>
            ) : null}
          </Card>

          {can("ai.use") ? (
            <Card>
              <CardHeader title={<span className="inline-flex items-center gap-1.5"><Bot className="size-4 text-accent" aria-hidden /> AI assist</span>} description="Grounded in this ticket and the knowledge base" />
              <AiPanel ticketId={ticket.id} current={{ category: ticket.category, priority: ticket.priority }} />
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Activity" description={`${comments.length} comment${comments.length === 1 ? "" : "s"} · ${events.length} events`} />
            <ol className="px-4 py-3">
              {entries.map((en) =>
                en.kind === "comment" ? (
                  <li key={en.c.id} className="relative flex gap-3 pb-4 last:pb-0">
                    <span className={cn("grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold", en.c.authorId ? "bg-accent-soft text-accent" : "bg-surface-3 text-fg-2")} aria-hidden>
                      {en.c.authorId ? initials(en.c.authorName) : <Workflow className="size-3.5" />}
                    </span>
                    <div className={cn("min-w-0 flex-1 rounded-md border px-3 py-2", en.c.internal ? "border-warn/30 bg-warn-soft/50" : "border-line bg-surface")}>
                      <p className="flex flex-wrap items-center gap-x-2 text-xs">
                        <span className="font-medium text-fg">{en.c.authorName}</span>
                        {en.c.internal ? (
                          <span className="inline-flex items-center gap-1 text-warn"><Lock className="size-3" aria-hidden />Internal note</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-muted"><MessageSquare className="size-3" aria-hidden />Reply</span>
                        )}
                        <time className="text-muted" dateTime={en.c.createdAt} title={formatDateTime(en.c.createdAt)}>{relativeTime(en.c.createdAt, now)}</time>
                      </p>
                      <p className="mt-1 text-[13px] whitespace-pre-wrap text-fg-2">{en.c.body}</p>
                    </div>
                  </li>
                ) : (
                  <li key={en.e.id} className="flex items-center gap-3 pb-4 pl-2 text-xs text-muted last:pb-0">
                    <span className="size-3 shrink-0 rounded-full border-2 border-line-strong bg-bg" aria-hidden />
                    <span>
                      <span className="text-fg-2">{en.e.actorName}</span> {eventText(en.e)} · <time dateTime={en.e.createdAt} title={formatDateTime(en.e.createdAt)}>{relativeTime(en.e.createdAt, now)}</time>
                    </span>
                  </li>
                ),
              )}
            </ol>
            {editable ? <CommentForm ticketId={ticket.id} /> : null}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <Card>
            <CardHeader title="Properties" />
            <TicketProperties
              ticket={ticket}
              staff={staff.map((s) => ({ id: s.id, name: s.fullName }))}
              assets={assets.map((a) => ({ id: a.id, name: a.name }))}
              allowedStatuses={TICKET_STATUSES.filter((s) => canTransition(ticket.status, s))}
              editable={editable}
            />
            {!editable ? <p className="px-4 pb-3 text-xs text-muted">Read-only: your role can view tickets but not change them.</p> : null}
          </Card>

          <Card>
            <CardHeader title="Service level" description={`${PRIORITY_LABEL[ticket.priority]} priority policy`} />
            <div className="p-4">
              <DescriptionList
                items={[
                  ["Resolve by", formatDateTime(ticket.slaDueAt)],
                  ["Response target", formatDuration(SLA_POLICY[ticket.priority].responseMs)],
                  ["First response", firstResponseMs === null ? <span className="text-muted">Not yet</span> : formatDuration(firstResponseMs)],
                  ["Resolved", ticket.resolvedAt ? formatDateTime(ticket.resolvedAt) : <span className="text-muted">Open</span>],
                  ["Assignee", assignee?.fullName ?? <span className="text-muted">Unassigned</span>],
                ]}
              />
            </div>
          </Card>

          <Card>
            <CardHeader title="Requester" />
            <div className="p-4">
              <DescriptionList items={[["Name", ticket.requesterName], ["Email", <a key="e" href={`mailto:${ticket.requesterEmail}`} className="text-accent hover:underline">{ticket.requesterEmail}</a>]]} />
            </div>
          </Card>

          {asset ? (
            <Card>
              <CardHeader title={<span className="inline-flex items-center gap-1.5"><Cpu className="size-4 text-muted" aria-hidden />Device</span>} actions={<HealthBadge health={asset.health} />} />
              <div className="p-4">
                <DescriptionList
                  items={[
                    ["Name", <Link key="n" href={`/assets/${asset.id}`} className="text-accent hover:underline">{asset.name}</Link>],
                    ["Model", [asset.manufacturer, asset.model].filter(Boolean).join(" ") || null],
                    ["OS", asset.os],
                    ["Last seen", relativeTime(asset.lastSeenAt, now)],
                  ]}
                />
              </div>
            </Card>
          ) : null}

          {ticket.aiTriage ? (
            <Card>
              <CardHeader title="AI triage" description={`${relativeTime(ticket.aiTriage.createdAt, now)} · ${ticket.aiTriage.provider === "demo" ? "offline demo model" : ticket.aiTriage.provider}`} />
              <div className="p-4 text-[13px]">
                <p className="flex flex-wrap gap-1.5">
                  <Badge>{CATEGORY_LABEL[ticket.aiTriage.category]}</Badge>
                  <Badge>{PRIORITY_LABEL[ticket.aiTriage.priority]}</Badge>
                  <span className="text-xs text-muted tabular">{Math.round(ticket.aiTriage.confidence * 100)}% confidence</span>
                </p>
                <p className="mt-2 text-fg-2">{ticket.aiTriage.rationale}</p>
              </div>
            </Card>
          ) : null}

          {ticket.aiSummary ? (
            <Card>
              <CardHeader title="AI summary" />
              <p className="p-4 text-[13px] text-fg-2">{ticket.aiSummary}</p>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Knowledge base" />
            <KbLinks
              ticketId={ticket.id}
              linked={articles.map((a) => ({ id: a.id, title: a.title, slug: a.slug }))}
              suggested={suggested.map((s) => ({ id: s.article.id, title: s.article.title, slug: s.article.slug }))}
              editable={editable}
            />
          </Card>

          {dupes.length ? (
            <Card>
              <CardHeader title={<span className="inline-flex items-center gap-1.5"><Copy className="size-4 text-warn" aria-hidden />Possible duplicates</span>} description="Similar open tickets in the last 14 days" />
              <ul>
                {dupes.map((d) => (
                  <li key={d.ticket.id} className="border-b border-line last:border-0">
                    <Link href={`/tickets/${d.ticket.id}`} className="block px-4 py-2.5 hover:bg-surface-2">
                      <span className="text-[13px]">
                        <span className="font-mono text-xs text-muted">{ticketRef(d.ticket.number)}</span> {d.ticket.title}
                      </span>
                      <span className="block text-xs text-muted">
                        {d.ticket.requesterName} · {Math.round(d.score * 100)}% similar
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </ReplyDraftProvider>
  );
}
