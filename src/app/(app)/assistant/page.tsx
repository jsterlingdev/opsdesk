import type { Metadata } from "next";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/ui/primitives";
import { ticketRef } from "@/lib/format";
import { OPEN_STATUSES } from "@/lib/labels";
import { aiStatus } from "@/server/ai/tasks";
import { requirePageUser } from "@/server/auth/page";
import { flatParams, isUuid } from "@/server/page-helpers";
import { AssistantChat } from "./assistant-chat";

export const metadata: Metadata = { title: "AI assistant" };

export default async function AssistantPage({ searchParams }: PageProps<"/assistant">) {
  const { ctx, can } = await requirePageUser();
  if (!can("ai.use")) return <NoAccess what="the AI assistant" />;
  const params = flatParams(await searchParams);
  const [tickets, reports] = await Promise.all([
    ctx.store.tickets.list({ where: { status: { in: [...OPEN_STATUSES] } }, orderBy: [{ field: "createdAt", dir: "desc" }], limit: 60 }),
    ctx.store.diagnostics.list({ orderBy: [{ field: "collectedAt", dir: "desc" }], limit: 30 }),
  ]);
  const ai = aiStatus();
  return (
    <>
      <PageHeader
        title="AI assistant"
        description="Ask a troubleshooting question. Answers are grounded in the knowledge base and cite their sources. The assistant can suggest workflows but never runs them or executes commands."
      />
      <AssistantChat
        provider={ai.provider}
        model={ai.model}
        tickets={tickets.map((t) => ({ id: t.id, label: `${ticketRef(t.number)} · ${t.title}` }))}
        reports={reports.map((r) => ({ id: r.id, label: `${r.hostname} · score ${r.healthScore} · ${r.collectedAt.slice(0, 10)}` }))}
        initialTicket={params.ticket && isUuid(params.ticket) ? params.ticket : ""}
        initialDiagnostic={params.diagnostic && isUuid(params.diagnostic) ? params.diagnostic : ""}
      />
    </>
  );
}
