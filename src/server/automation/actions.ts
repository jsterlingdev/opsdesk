import "server-only";
import { z } from "zod";
import { slaState } from "@/lib/sla";
import { TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUSES, type WorkflowRun } from "@/lib/types";
import { isOpenStatus } from "@/lib/labels";
import type { ServiceContext } from "@/server/context";
import { nowOf } from "@/server/context";
import { addComment, createTicket, escalateTicket, recordAutomationEvent, updateTicket } from "@/server/services/tickets";
import { notify } from "@/server/services/notifications";

export class ActionError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ActionError";
  }
}

export interface ActionContext {
  svc: ServiceContext;
  run: WorkflowRun;
  attempt: number;
}

export interface ActionResult {
  message: string;
  output?: Record<string, unknown>;
}

export interface ActionDef<P = Record<string, unknown>> {
  id: string;
  label: string;
  /** internal = changes OpsDesk's own data; simulated = stands in for an external system and changes nothing outside OpsDesk. */
  kind: "internal" | "simulated";
  system: string;
  params: z.ZodType<P>;
  preview(p: P): string;
  execute(p: P, ac: ActionContext): Promise<ActionResult>;
}

const email = z.email().max(200);
const define = <P>(d: ActionDef<P>) => d as unknown as ActionDef<Record<string, unknown>>;

/**
 * Demonstration failure hooks so retries and failure handling can be seen without real systems:
 *  - an address containing "+flaky" fails the first attempt of directory actions with a transient error
 *  - an address containing "+nolicense" makes license assignment fail permanently
 */
function simulateTransient(addr: string, ac: ActionContext, system: string) {
  if (addr.includes("+flaky") && ac.attempt === 1) throw new ActionError(`${system} returned HTTP 503 (simulated transient error)`, true);
}

export const SOFTWARE_CATALOG: Array<{ name: string; aliases: string[]; licensed: boolean }> = [
  { name: "7-Zip", aliases: ["7-zip", "7zip", "7 zip"], licensed: false },
  { name: "Notepad++", aliases: ["notepad++", "notepad plus"], licensed: false },
  { name: "Visual Studio Code", aliases: ["vs code", "vscode", "visual studio code"], licensed: false },
  { name: "Zoom Workplace", aliases: ["zoom"], licensed: false },
  { name: "Adobe Acrobat Reader", aliases: ["acrobat reader", "adobe reader", "pdf reader"], licensed: false },
  { name: "Slack", aliases: ["slack"], licensed: false },
  { name: "Mozilla Firefox", aliases: ["firefox"], licensed: false },
  { name: "Microsoft Visio", aliases: ["visio"], licensed: true },
  { name: "Adobe Acrobat Pro", aliases: ["acrobat pro"], licensed: true },
];

export function matchCatalog(text: string) {
  const t = text.toLowerCase();
  return SOFTWARE_CATALOG.find((c) => c.aliases.some((a) => t.includes(a))) ?? null;
}

export const ACTIONS: Record<string, ActionDef> = Object.fromEntries(
  [
    // ------------------------------------------------------------ simulated: directory / identity
    define({
      id: "directory.create_user",
      label: "Create directory account",
      kind: "simulated",
      system: "Entra ID / Active Directory",
      params: z.object({ displayName: z.string().min(2).max(120), email, department: z.string().max(60), jobTitle: z.string().max(120), managerEmail: email }),
      preview: (p) => `Would create account ${p.email} (${p.displayName}, ${p.jobTitle}, ${p.department}) with manager ${p.managerEmail}.`,
      async execute(p, ac) {
        simulateTransient(p.email, ac, "Directory API");
        return { message: `Created account ${p.email} for ${p.displayName}.`, output: { upn: p.email, objectId: `sim-${p.email.split("@")[0]}` } };
      },
    }),
    define({
      id: "directory.add_to_groups",
      label: "Add to groups",
      kind: "simulated",
      system: "Entra ID / Active Directory",
      params: z.object({ email, groups: z.array(z.string().min(1).max(80)).min(1).max(20) }),
      preview: (p) => `Would add ${p.email} to: ${p.groups.join(", ")}.`,
      async execute(p, ac) {
        simulateTransient(p.email, ac, "Directory API");
        return { message: `Added ${p.email} to ${p.groups.length} groups.`, output: { groups: p.groups } };
      },
    }),
    define({
      id: "directory.disable_user",
      label: "Disable sign-in",
      kind: "simulated",
      system: "Entra ID / Active Directory",
      params: z.object({ email }),
      preview: (p) => `Would block sign-in for ${p.email}.`,
      async execute(p, ac) {
        simulateTransient(p.email, ac, "Directory API");
        return { message: `Sign-in blocked for ${p.email}.` };
      },
    }),
    define({
      id: "directory.revoke_sessions",
      label: "Revoke sessions",
      kind: "simulated",
      system: "Entra ID",
      params: z.object({ email }),
      preview: (p) => `Would revoke all refresh tokens and sessions for ${p.email}.`,
      async execute(p) {
        return { message: `All sessions revoked for ${p.email}.` };
      },
    }),
    define({
      id: "directory.verify_identity",
      label: "Verify identity",
      kind: "simulated",
      system: "Help desk verification",
      params: z.object({ email, method: z.enum(["manager_callback", "verification_code"]) }),
      preview: (p) => `Would verify ${p.email} by ${p.method.replace("_", " ")}.`,
      async execute(p) {
        return { message: `Identity of ${p.email} verified by ${p.method.replace("_", " ")} (simulated; the approver attests to this check).` };
      },
    }),
    define({
      id: "directory.reset_password",
      label: "Reset password",
      kind: "simulated",
      system: "Entra ID / Active Directory",
      params: z.object({ email }),
      preview: (p) => `Would reset the password for ${p.email}, require change at next sign-in, and deliver a temporary password to the manager.`,
      async execute(p, ac) {
        simulateTransient(p.email, ac, "Directory API");
        // The temporary password is never generated, logged or returned by OpsDesk.
        return { message: `Password reset for ${p.email}; change required at next sign-in.` };
      },
    }),
    define({
      id: "directory.unlock_account",
      label: "Unlock account",
      kind: "simulated",
      system: "Active Directory",
      params: z.object({ email }),
      preview: (p) => `Would unlock ${p.email}.`,
      async execute(p, ac) {
        simulateTransient(p.email, ac, "Directory API");
        return { message: `Account ${p.email} unlocked.` };
      },
    }),
    // ------------------------------------------------------------ simulated: Microsoft 365
    define({
      id: "m365.assign_license",
      label: "Assign license",
      kind: "simulated",
      system: "Microsoft 365",
      params: z.object({ email, sku: z.string().min(2).max(80) }),
      preview: (p) => `Would assign ${p.sku} to ${p.email}.`,
      async execute(p) {
        if (p.email.includes("+nolicense")) throw new ActionError(`No available ${p.sku} licenses (simulated)`, false);
        return { message: `Assigned ${p.sku} to ${p.email}.` };
      },
    }),
    define({
      id: "m365.remove_licenses",
      label: "Remove licenses",
      kind: "simulated",
      system: "Microsoft 365",
      params: z.object({ email }),
      preview: (p) => `Would remove all licenses from ${p.email}.`,
      async execute(p) {
        return { message: `Removed licenses from ${p.email}.` };
      },
    }),
    define({
      id: "m365.convert_mailbox_shared",
      label: "Convert mailbox to shared",
      kind: "simulated",
      system: "Exchange Online",
      params: z.object({ email, delegateEmail: email }),
      preview: (p) => `Would convert ${p.email} to a shared mailbox and grant ${p.delegateEmail} full access.`,
      async execute(p, ac) {
        simulateTransient(p.email, ac, "Exchange Online");
        return { message: `Mailbox ${p.email} converted to shared; ${p.delegateEmail} granted access.` };
      },
    }),
    // ------------------------------------------------------------ simulated: endpoint + email
    define({
      id: "endpoint.install_software",
      label: "Deploy software",
      kind: "simulated",
      system: "Intune",
      params: z.object({ requestText: z.string().max(6000), assetId: z.string().nullable().optional() }),
      preview: (p) => {
        const m = matchCatalog(p.requestText);
        return m ? `Would deploy ${m.name} from the approved catalog${m.licensed ? " (requires a license — would stop for approval)" : ""}.` : "No approved catalog package matches; would route to security review.";
      },
      async execute(p) {
        const m = matchCatalog(p.requestText);
        if (!m) throw new ActionError("request does not match an approved catalog package", false);
        if (m.licensed) throw new ActionError(`${m.name} needs a paid license and manager approval`, false);
        return { message: `Queued ${m.name} for deployment.`, output: { package: m.name } };
      },
    }),
    define({
      id: "endpoint.disk_cleanup",
      label: "Run disk cleanup",
      kind: "simulated",
      system: "Intune remediation script",
      params: z.object({ assetName: z.string().min(1).max(63) }),
      preview: (p) => `Would run the read-safe cleanup remediation (temp files, component store) on ${p.assetName}. User files are never deleted.`,
      async execute(p) {
        return { message: `Cleanup remediation queued for ${p.assetName}.` };
      },
    }),
    define({
      id: "email.send",
      label: "Send email",
      kind: "simulated",
      system: "Email (SMTP)",
      params: z.object({ to: email, subject: z.string().min(1).max(200), body: z.string().min(1).max(5000) }),
      preview: (p) => `Would email ${p.to}: "${p.subject}".`,
      async execute(p) {
        return { message: `Email "${p.subject}" sent to ${p.to}.` };
      },
    }),
    // ------------------------------------------------------------ internal: OpsDesk data
    define({
      id: "ticket.create",
      label: "Create ticket",
      kind: "internal",
      system: "OpsDesk",
      params: z.object({
        title: z.string().min(5).max(160),
        description: z.string().min(10).max(5000),
        priority: z.enum(TICKET_PRIORITIES),
        category: z.enum(TICKET_CATEGORIES),
        requesterName: z.string().min(2).max(120),
        requesterEmail: z.string().max(200).nullable(),
        assetId: z.string().nullable().optional(),
      }),
      preview: (p) => `Would create a ${p.priority} ${p.category.replace("_", " ")} ticket: "${p.title}".`,
      async execute(p, ac) {
        const t = await createTicket(
          ac.svc,
          {
            title: p.title,
            description: p.description,
            priority: p.priority,
            category: p.category,
            requesterName: p.requesterName,
            requesterEmail: p.requesterEmail && z.email().safeParse(p.requesterEmail).success ? p.requesterEmail : "it-automation@northwind.example",
            assetId: p.assetId && z.uuid().safeParse(p.assetId).success ? p.assetId : null,
          },
          { triage: false },
        );
        await recordAutomationEvent(ac.svc, t.id, { workflow: ac.run.workflowKey, runId: ac.run.id, action: "created" });
        return { message: `Created ticket INC-${t.number}.`, output: { ticketId: t.id, number: t.number } };
      },
    }),
    define({
      id: "ticket.comment",
      label: "Comment on ticket",
      kind: "internal",
      system: "OpsDesk",
      params: z.object({ ticketId: z.uuid(), body: z.string().min(1).max(5000), internal: z.boolean() }),
      preview: (p) => `Would add ${p.internal ? "an internal note" : "a public reply"}: "${p.body.slice(0, 80)}${p.body.length > 80 ? "…" : ""}".`,
      async execute(p, ac) {
        await addComment(ac.svc, p.ticketId, { body: p.body, internal: p.internal });
        await recordAutomationEvent(ac.svc, p.ticketId, { workflow: ac.run.workflowKey, runId: ac.run.id, action: "commented" });
        return { message: `Added ${p.internal ? "internal note" : "reply"} to ticket.` };
      },
    }),
    define({
      id: "ticket.update",
      label: "Update ticket",
      kind: "internal",
      system: "OpsDesk",
      params: z.object({ ticketId: z.uuid(), status: z.enum(TICKET_STATUSES).optional(), resolutionNotes: z.string().min(5).max(5000).optional() }),
      preview: (p) => `Would set ticket status to ${p.status ?? "unchanged"}.`,
      async execute(p, ac) {
        const { ticketId, ...patch } = p;
        const t = await updateTicket(ac.svc, ticketId, patch);
        await recordAutomationEvent(ac.svc, ticketId, { workflow: ac.run.workflowKey, runId: ac.run.id, action: `status → ${t.status}` });
        return { message: `Ticket INC-${t.number} is now ${t.status.replace("_", " ")}.` };
      },
    }),
    define({
      id: "ticket.escalate_breaching",
      label: "Escalate SLA breaches",
      kind: "internal",
      system: "OpsDesk",
      params: z.object({ maxTickets: z.number().int().min(1).max(100) }),
      preview: (p) => `Would raise priority on up to ${p.maxTickets} open tickets that are breached or at risk, skipping any escalated in the last 24 hours.`,
      async execute(p, ac) {
        const now = nowOf(ac.svc);
        const open = await ac.svc.store.tickets.list({ where: { status: { in: ["new", "open", "in_progress"] } }, limit: 5000 });
        const candidates = open.filter((t) => isOpenStatus(t.status) && ["breached", "at_risk"].includes(slaState(t, now)));
        const since = new Date(now.getTime() - 86_400_000).toISOString();
        let escalated = 0;
        const numbers: number[] = [];
        for (const t of candidates) {
          if (escalated >= p.maxTickets) break;
          const recent = await ac.svc.store.ticketEvents.count({ where: { ticketId: t.id, type: "escalated", createdAt: { gte: since } } });
          if (recent) continue;
          await escalateTicket(ac.svc, t, slaState(t, now) === "breached" ? "SLA target has passed." : "Less than 25% of the SLA window remains.");
          escalated++;
          numbers.push(t.number);
        }
        if (escalated) {
          await notify(ac.svc, "technicians", {
            kind: "escalation",
            title: `${escalated} ticket${escalated === 1 ? "" : "s"} escalated for SLA`,
            body: numbers.map((n) => `INC-${n}`).join(", "),
            link: "/tickets?sla=breached",
          });
        }
        return { message: escalated ? `Escalated ${escalated} ticket(s): ${numbers.map((n) => `INC-${n}`).join(", ")}.` : "No tickets needed escalation.", output: { escalated, tickets: numbers } };
      },
    }),
    define({
      id: "notify",
      label: "Send notification",
      kind: "internal",
      system: "OpsDesk",
      params: z.object({ audience: z.enum(["admins", "technicians", "requester"]), title: z.string().min(1).max(160), body: z.string().max(1000) }),
      preview: (p) => `Would notify ${p.audience}: "${p.title}".`,
      async execute(p, ac) {
        const audience = p.audience === "requester" ? (ac.run.requestedBy ? { userId: ac.run.requestedBy } : "admins") : p.audience;
        const n = await notify(ac.svc, audience, { kind: "automation", title: p.title, body: p.body, link: `/automation/runs/${ac.run.id}` });
        return { message: `Notified ${n} recipient(s).` };
      },
    }),
    define({
      id: "report.weekly",
      label: "Compile weekly report",
      kind: "internal",
      system: "OpsDesk + AI",
      params: z.object({ days: z.number().int().min(1).max(31) }),
      preview: () => "Would compile ticket, SLA, device and automation figures and generate an AI summary.",
      async execute(_p, ac) {
        const { getDashboardMetrics } = await import("@/server/services/metrics");
        const { writeWeeklyReport } = await import("@/server/ai/tasks");
        const metrics = await getDashboardMetrics(ac.svc);
        const report = await writeWeeklyReport(metrics);
        return { message: `Report compiled (${report.provider}).`, output: { ...report.data, provider: report.provider, figures: { open: metrics.tickets.open, sla: metrics.tickets.slaCompliance30d } } };
      },
    }),
  ].map((a) => [a.id, a]),
);

export function isSimulated(actionId: string): boolean {
  return ACTIONS[actionId]?.kind === "simulated";
}
