import "server-only";
import type { z } from "zod";
import type { DiagnosticReport, KbArticle, Ticket, TicketComment } from "@/lib/types";
import type { ServiceContext } from "@/server/context";
import { env } from "@/server/env";
import { retrieveArticles } from "@/server/services/kb";
import type { DashboardMetrics } from "@/server/services/metrics";
import { demoClassify, extractSteps, keywordOverlap, suggestWorkflows } from "./demo";
import { detectInjection, redact, SYSTEM_RULES, wrapUntrusted } from "./guards";
import { getRemoteProvider, type StructuredRequest } from "./providers";
import {
  assistantOutput,
  classifyOutput,
  draftReplyOutput,
  normalizeAssistant,
  normalizeClassify,
  summarizeOutput,
  troubleshootOutput,
  weeklyReportOutput,
  type AssistantOutput,
  type ClassifyOutput,
  type DraftReplyOutput,
  type SummarizeOutput,
  type TroubleshootOutput,
  type WeeklyReportOutput,
} from "./schemas";

export interface AiResult<T> {
  data: T;
  provider: string;
  model: string | null;
  /** Set when a configured remote provider failed and the demo provider answered instead. */
  fallbackReason?: string;
  injectionSignals: string[];
  durationMs: number;
}

export interface Citation {
  id: string;
  title: string;
  slug: string;
}

async function runStructured<S extends z.ZodType>(
  req: StructuredRequest<S>,
  demo: () => z.infer<S>,
  opts: { injectionSignals?: string[]; normalize?: (v: z.infer<S>) => z.infer<S> } = {},
): Promise<AiResult<z.infer<S>>> {
  const started = Date.now();
  const provider = getRemoteProvider();
  const normalize = opts.normalize ?? ((v: z.infer<S>) => v);
  const base = { injectionSignals: opts.injectionSignals ?? [] };
  if (!provider) {
    return { ...base, data: normalize(req.schema.parse(demo())), provider: "demo", model: null, durationMs: Date.now() - started };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.aiTimeoutMs);
  try {
    const raw = await provider.generate(req, controller.signal);
    // Validate again on our side: never trust that the SDK or provider enforced the schema.
    const data = normalize(req.schema.parse(raw));
    return { ...base, data, provider: provider.name, model: provider.model, durationMs: Date.now() - started };
  } catch (err) {
    const reason = controller.signal.aborted ? `timed out after ${env.aiTimeoutMs} ms` : err instanceof Error ? err.message.slice(0, 200) : "unknown error";
    console.warn(`[opsdesk] AI provider ${provider.name} failed for ${req.name}: ${reason}; using demo provider`);
    return { ...base, data: normalize(req.schema.parse(demo())), provider: "demo", model: null, fallbackReason: reason, durationMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

function articleContext(articles: KbArticle[]): string {
  if (!articles.length) return "No knowledge base articles matched.";
  return articles
    .map((a) => `<article id="${a.id}" title="${a.title.replace(/"/g, "'")}">\n${wrapUntrusted("kb", `${a.summary}\n\n${a.body}`, 3500)}\n</article>`)
    .join("\n");
}

function ticketText(t: Pick<Ticket, "title" | "description">): string {
  return `Title: ${t.title}\nDescription: ${t.description}`;
}

function toCitations(ids: string[], retrieved: KbArticle[]): Citation[] {
  const byId = new Map(retrieved.map((a) => [a.id, a]));
  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const id of ids) {
    const a = byId.get(id);
    // Drop anything the model cited that we did not actually give it.
    if (!a || seen.has(id)) continue;
    seen.add(id);
    out.push({ id: a.id, title: a.title, slug: a.slug });
  }
  return out;
}

// ---------------------------------------------------------------- classify

export async function classifyTicket(t: { title: string; description: string }): Promise<AiResult<ClassifyOutput>> {
  const injectionSignals = detectInjection(`${t.title}\n${t.description}`);
  return runStructured(
    {
      name: "ticket_classification",
      system: SYSTEM_RULES,
      user: `Classify this IT support ticket.
Categories: network, account_access, email_collaboration, hardware, software, printing, security, other.
Priority guide: critical = outage affecting many users or an active security incident; high = a user is fully blocked or a likely security issue; medium = degraded but working; low = requests and questions.
Return confidence between 0 and 1 and a one-sentence rationale.

${wrapUntrusted("ticket", redact(ticketText(t)))}`,
      schema: classifyOutput,
      maxTokens: 2000,
      effort: "low",
    },
    () => demoClassify(t.title, t.description),
    { injectionSignals, normalize: normalizeClassify },
  );
}

// ---------------------------------------------------------------- summarize

export async function summarizeTicket(ticket: Ticket, comments: TicketComment[]): Promise<AiResult<SummarizeOutput>> {
  const thread = comments.map((c) => `[${c.internal ? "internal note" : "reply"}] ${c.authorName}: ${c.body}`).join("\n");
  const injectionSignals = detectInjection(`${ticket.description}\n${thread}`);
  return runStructured(
    {
      name: "ticket_summary",
      system: SYSTEM_RULES,
      user: `Summarize this ticket for a technician picking it up. 2–3 sentences, then key facts (error codes, device, what was tried) and the single best next action.
Status: ${ticket.status}. Priority: ${ticket.priority}. Category: ${ticket.category}.${ticket.resolutionNotes ? `\nResolution notes: ${ticket.resolutionNotes}` : ""}

${wrapUntrusted("ticket", redact(ticketText(ticket)))}
${wrapUntrusted("thread", redact(thread || "No comments yet."))}`,
      schema: summarizeOutput,
      maxTokens: 3000,
      effort: "low",
    },
    () => {
      const firstSentence = ticket.description.split(/(?<=[.!?])\s+/)[0] ?? ticket.description;
      const codes = `${ticket.title} ${ticket.description}`.match(/\b(0x[0-9a-f]{6,8}|AADSTS\d+|[A-Z_]{3,}_[A-Z_]{3,}|169\.254\.\d+\.\d+)\b/gi) ?? [];
      const last = [...comments].reverse().find((c) => !c.internal) ?? comments.at(-1);
      const facts = [
        `${ticket.requesterName} reported: ${firstSentence}`,
        ...(codes.length ? [`Error codes / identifiers: ${[...new Set(codes)].join(", ")}`] : []),
        `${comments.length} comment${comments.length === 1 ? "" : "s"} on the ticket${last ? `; latest from ${last.authorName}` : ""}.`,
      ];
      const resolved = ticket.status === "resolved" || ticket.status === "closed";
      return {
        summary: `${ticket.priority[0]!.toUpperCase()}${ticket.priority.slice(1)}-priority ${ticket.category.replace("_", " ")} issue: ${ticket.title}. ${resolved ? `Resolved — ${ticket.resolutionNotes ?? "no notes"}` : `Currently ${ticket.status.replace("_", " ")}.`}`,
        keyFacts: facts,
        nextAction: resolved ? "Confirm with the requester and close." : comments.length ? "Follow up with the requester on the last update and continue the linked KB steps." : "Acknowledge the requester and start with the suggested troubleshooting steps.",
      };
    },
    { injectionSignals },
  );
}

// ---------------------------------------------------------------- troubleshoot

export async function troubleshootTicket(ctx: ServiceContext, ticket: Pick<Ticket, "title" | "description">) {
  const query = `${ticket.title} ${ticket.description}`;
  const hits = await retrieveArticles(ctx, query, 4);
  const articles = hits.map((h) => h.article);
  const injectionSignals = detectInjection(query);
  const result = await runStructured(
    {
      name: "troubleshooting_steps",
      system: SYSTEM_RULES,
      user: `Suggest an ordered troubleshooting procedure (3–7 steps) for this ticket using the knowledge base articles. Give the most likely cause. Cite the article ids you used.

${wrapUntrusted("ticket", redact(ticketText(ticket)))}

Knowledge base:
${articleContext(articles)}`,
      schema: troubleshootOutput,
      maxTokens: 4000,
      effort: "medium",
    },
    (): TroubleshootOutput => {
      const top = hits[0];
      // BM25 scores on this corpus: ~6+ is a clear topical match, ~12+ a strong one (see tests/unit/ai.test.ts).
      const strong = top && top.score >= 6;
      if (!top || !strong) {
        return {
          likelyCause: "Not enough information to identify a likely cause.",
          steps: [
            { title: "Confirm scope", detail: "Is it one user, a team, or a site? Check for related open tickets." },
            { title: "Collect exact error text", detail: "Ask for a screenshot and the time it happened." },
            { title: "Run the OpsDesk diagnostic utility", detail: "Import the report to see device health, disk, memory and DNS results." },
          ],
          citations: [],
          confidence: "low",
          uncertainty: "No knowledge base article closely matches this ticket. These are general first steps.",
        };
      }
      return {
        likelyCause: top.article.summary,
        steps: extractSteps(top.article, 6),
        citations: hits.slice(0, 2).map((h) => h.article.id),
        confidence: top.score >= 12 ? "high" : "medium",
        uncertainty: top.score >= 12 ? "Steps come from the closest-matching KB article; confirm the symptoms match before acting." : "The match is partial. Verify the symptoms against the cited article before following every step.",
      };
    },
    { injectionSignals },
  );
  return { ...result, citations: toCitations(result.data.citations, articles) };
}

// ---------------------------------------------------------------- draft reply

export async function draftReply(ctx: ServiceContext, ticket: Ticket, comments: TicketComment[], technicianName: string) {
  const hits = await retrieveArticles(ctx, `${ticket.title} ${ticket.description}`, 2);
  const articles = hits.map((h) => h.article);
  const publicThread = comments.filter((c) => !c.internal).map((c) => `${c.authorName}: ${c.body}`).join("\n");
  const result = await runStructured(
    {
      name: "draft_reply",
      system: SYSTEM_RULES,
      user: `Draft a short, professional reply from ${technicianName} to the requester. Plain language, no jargon the user would not know, at most 3 short steps they can try, and what happens next. Do not promise timelines you cannot know. Do not include a subject line. Address them by first name.
Requester first name: ${ticket.requesterName.split(" ")[0]}
Ticket status: ${ticket.status}

${wrapUntrusted("ticket", redact(ticketText(ticket)))}
${wrapUntrusted("thread", redact(publicThread || "No replies yet."))}

Knowledge base:
${articleContext(articles)}`,
      schema: draftReplyOutput,
      maxTokens: 2000,
      effort: "low",
    },
    (): DraftReplyOutput => {
      const first = ticket.requesterName.split(" ")[0];
      const steps = articles[0] ? extractSteps(articles[0], 3).map((s, i) => `${i + 1}. ${s.title}`) : [];
      const body = [
        `Hi ${first},`,
        "",
        `Thanks for reporting "${ticket.title}". I'm looking into it now.`,
        ...(steps.length ? ["", "In the meantime, could you try the following and let me know the result?", ...steps] : []),
        "",
        "I'll update this ticket as soon as I have more information.",
        "",
        `Best regards,`,
        technicianName,
      ].join("\n");
      return { body };
    },
    { injectionSignals: detectInjection(`${ticket.description}\n${publicThread}`) },
  );
  return { ...result, citations: toCitations(articles.map((a) => a.id), articles) };
}

// ---------------------------------------------------------------- assistant

export interface AssistantInput {
  message: string;
  ticket?: Ticket | null;
  diagnostic?: DiagnosticReport | null;
  allowedWorkflows: { key: string; name: string; description: string }[];
}

export async function askAssistant(ctx: ServiceContext, input: AssistantInput) {
  const contextText = [input.message, input.ticket ? ticketText(input.ticket) : "", input.diagnostic?.findings.map((f) => f.message).join(" ") ?? ""].join("\n");
  const hits = await retrieveArticles(ctx, contextText, 4);
  const articles = hits.map((h) => h.article);
  const injectionSignals = detectInjection(`${input.message}\n${input.ticket?.description ?? ""}`);
  const allow = new Set(input.allowedWorkflows.map((w) => w.key));

  const diagnosticSummary = input.diagnostic
    ? `Device ${input.diagnostic.hostname}, health score ${input.diagnostic.healthScore}/100, collected ${input.diagnostic.collectedAt}.\nFindings:\n${input.diagnostic.findings.map((f) => `- [${f.severity}] ${f.message}`).join("\n") || "- none"}`
    : "";

  const result = await runStructured(
    {
      name: "assistant_answer",
      system: SYSTEM_RULES,
      user: `Answer the technician's question. Use the knowledge base articles and any ticket or diagnostic context. Give ordered steps when useful. State uncertainty honestly.
Workflow allowlist (suggest only keys from this list, and only when clearly relevant):
${input.allowedWorkflows.map((w) => `- ${w.key}: ${w.name}`).join("\n") || "- none"}

${wrapUntrusted("question", redact(input.message), 4000)}
${input.ticket ? wrapUntrusted("ticket", redact(ticketText(input.ticket))) : ""}
${diagnosticSummary ? wrapUntrusted("diagnostic", diagnosticSummary) : ""}

Knowledge base:
${articleContext(articles)}`,
      schema: assistantOutput,
      maxTokens: 6000,
      effort: "medium",
    },
    (): AssistantOutput => {
      const top = hits[0];
      const relevant = top && (top.score >= 6 || (top.score >= 3 && keywordOverlap(contextText, top.article) > 0.2));
      const wf = suggestWorkflows(contextText);
      const diagLine = input.diagnostic
        ? input.diagnostic.findings.length
          ? `The diagnostic report for ${input.diagnostic.hostname} scored ${input.diagnostic.healthScore}/100. Main findings: ${input.diagnostic.findings.slice(0, 3).map((f) => f.message).join(" ")}`
          : `The diagnostic report for ${input.diagnostic.hostname} scored ${input.diagnostic.healthScore}/100 with no findings.`
        : "";
      if (!relevant) {
        return {
          answer: [diagLine, "I couldn't find a knowledge base article that covers this closely, so I can't give a confident procedure."].filter(Boolean).join("\n\n"),
          steps: ["Confirm the exact error message and when it started.", "Check whether other users are affected.", "Search the knowledge base with the error code or product name."],
          citations: [],
          confidence: "low",
          uncertainty: "No closely matching KB article. Treat this as general guidance and verify before acting.",
          suggestedWorkflows: wf,
        };
      }
      const second = hits[1] && hits[1].score >= 6 && hits[1].score > top.score * 0.75 ? hits[1] : null;
      return {
        answer: [
          diagLine,
          `The closest knowledge base article is "${top.article.title}". ${top.article.summary}`,
          second ? `"${second.article.title}" may also apply.` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
        steps: extractSteps(top.article, 6).map((s) => (s.detail ? `${s.title} — ${s.detail}` : s.title)),
        citations: [top.article.id, ...(second ? [second.article.id] : [])],
        confidence: top.score >= 10 ? "medium" : "low",
        uncertainty: "Demo mode uses keyword retrieval rather than a language model, so it can miss context. Check the cited article before following the steps.",
        suggestedWorkflows: wf,
      };
    },
    { injectionSignals, normalize: normalizeAssistant },
  );

  const data = {
    ...result.data,
    // Keep only workflows that exist and are enabled; the model cannot invent automation.
    suggestedWorkflows: result.data.suggestedWorkflows.filter((k) => allow.has(k)),
  };
  return { ...result, data, citations: toCitations(result.data.citations, articles) };
}

// ---------------------------------------------------------------- weekly report

export async function writeWeeklyReport(m: DashboardMetrics): Promise<AiResult<WeeklyReportOutput>> {
  const facts = {
    openTickets: m.tickets.open,
    createdLast30d: m.tickets.created30d,
    resolvedLast30d: m.tickets.resolved30d,
    slaCompliance30d: m.tickets.slaCompliance30d,
    slaCompliancePrevious30d: m.tickets.slaCompliancePrev30d,
    avgResolutionHours30d: m.tickets.avgResolutionMs30d ? Math.round(m.tickets.avgResolutionMs30d / 360000) / 10 : null,
    breachedOpen: m.tickets.breachedOpen,
    openByCategory: m.tickets.openByCategory,
    devicesManaged: m.devices.managed,
    devicesByHealth: m.devices.byHealth,
    openAlerts: m.devices.openAlerts,
    automationSuccessRate30d: m.automation.successRate30d,
    automationFailed30d: m.automation.failed30d,
  };
  return runStructured(
    {
      name: "weekly_it_report",
      system: "You write concise weekly IT operations reports for an IT manager. Use only the figures provided. Do not invent numbers. Percentages are given as fractions between 0 and 1.",
      user: `Figures:\n${JSON.stringify(facts, null, 2)}\n\nWrite a one-sentence headline, 3–5 highlights, up to 3 risks and up to 3 recommendations.`,
      schema: weeklyReportOutput,
      maxTokens: 3000,
      effort: "low",
    },
    (): WeeklyReportOutput => {
      const pct = (v: number | null) => (v === null ? "n/a" : `${Math.round(v * 100)}%`);
      const trend = m.tickets.slaCompliance30d !== null && m.tickets.slaCompliancePrev30d !== null ? m.tickets.slaCompliance30d - m.tickets.slaCompliancePrev30d : null;
      const topCat = m.tickets.openByCategory[0];
      return {
        headline: `SLA compliance ${pct(m.tickets.slaCompliance30d)} over 30 days${trend !== null ? ` (${trend >= 0 ? "up" : "down"} ${Math.abs(Math.round(trend * 100))} pts)` : ""}; ${m.tickets.open} tickets open, ${m.tickets.breachedOpen} past SLA.`,
        highlights: [
          `${m.tickets.resolved30d} tickets resolved and ${m.tickets.created30d} created in the last 30 days.`,
          `Average resolution time ${facts.avgResolutionHours30d ?? "n/a"} hours.`,
          `Automation success rate ${pct(m.automation.successRate30d)} across ${m.automation.runs30d} runs.`,
          `${m.devices.byHealth.healthy} of ${m.devices.managed} managed devices healthy.`,
        ],
        risks: [
          ...(m.tickets.breachedOpen ? [`${m.tickets.breachedOpen} open tickets have breached SLA.`] : []),
          ...(m.devices.byHealth.critical ? [`${m.devices.byHealth.critical} devices in critical health.`] : []),
          ...(m.automation.failed30d ? [`${m.automation.failed30d} automation runs failed and may need follow-up.`] : []),
        ],
        recommendations: [
          ...(topCat ? [`Review the ${topCat.count} open ${topCat.category.replace("_", " ")} tickets for a common root cause.`] : []),
          ...(m.devices.byHealth.critical ? ["Schedule remediation for critical-health devices this week."] : []),
          "Keep KB articles current for the top recurring issues.",
        ],
      };
    },
  );
}

export function aiStatus() {
  const p = getRemoteProvider();
  return {
    provider: p?.name ?? "demo",
    model: p?.model ?? null,
    requested: env.requestedAiProvider,
    misconfigured: env.requestedAiProvider !== "demo" && !p,
  };
}
