import { CheckCircle2, CircleAlert } from "lucide-react";
import type { Metadata } from "next";
import { Badge, Card, CardHeader, DescriptionList, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { formatDuration } from "@/lib/format";
import { PRIORITY_LABEL } from "@/lib/labels";
import { SLA_POLICY } from "@/lib/sla";
import { TICKET_PRIORITIES } from "@/lib/types";
import { aiStatus } from "@/server/ai/tasks";
import { PERMISSIONS } from "@/server/auth/permissions";
import { requirePageUser } from "@/server/auth/page";
import { env } from "@/server/env";
import { ResetDemoButton } from "./reset-demo";

export const metadata: Metadata = { title: "System" };

const INTEGRATIONS = [
  { name: "Directory (Entra ID / Active Directory)", status: "Simulated", note: "Account create, disable, unlock, password reset, group membership" },
  { name: "Microsoft 365 licensing & mailboxes", status: "Simulated", note: "License assignment/removal, shared mailbox conversion" },
  { name: "Endpoint management (Intune)", status: "Simulated", note: "Software deployment, disk cleanup" },
  { name: "Email delivery", status: "Simulated", note: "Notifications to requesters and managers" },
  { name: "Ticketing, assets, KB, audit", status: "Implemented", note: "Stored in OpsDesk (in-memory demo or Supabase Postgres)" },
  { name: "Diagnostic utility import", status: "Implemented", note: "Python tool output, schema-validated" },
];

export default async function SettingsPage() {
  const { user, can } = await requirePageUser();
  const ai = aiStatus();
  return (
    <>
      <PageHeader title="System" description="Runtime configuration, integration status and policies. Secrets are never shown here." />
      <div className="grid gap-3 xl:grid-cols-2">
        <Card>
          <CardHeader title="Runtime" />
          <div className="p-4">
            <DescriptionList
              items={[
                ["Data store", env.dataMode === "memory" ? "In-memory demo (resets on restart)" : "Supabase Postgres with row-level security"],
                ["AI provider", ai.provider === "demo" ? "Offline demo model" : `${ai.provider} · ${ai.model}`],
                [
                  "AI configuration",
                  ai.misconfigured ? (
                    <span key="m" className="inline-flex items-center gap-1 text-warn"><CircleAlert className="size-3.5" aria-hidden />AI_PROVIDER={ai.requested} but no API key is set; using demo</span>
                  ) : (
                    <span key="m" className="inline-flex items-center gap-1 text-ok"><CheckCircle2 className="size-3.5" aria-hidden />OK</span>
                  ),
                ],
                ["AI timeout", `${env.aiTimeoutMs / 1000}s, then falls back to the demo model`],
                ["Scheduler", env.cronSecret ? "Vercel Cron (hourly) + manual" : "Manual only (CRON_SECRET not set)"],
                ["Signed in as", `${user.fullName} (${user.role})`],
              ]}
            />
          </div>
          {env.dataMode === "memory" && can("demo.reset") ? (
            <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
              <p className="text-xs text-muted">Restore the original demo dataset. Everyone&apos;s changes are discarded.</p>
              <ResetDemoButton />
            </div>
          ) : null}
        </Card>

        <Card>
          <CardHeader title="Integrations" description="What is real and what is simulated" />
          <ul>
            {INTEGRATIONS.map((i) => (
              <li key={i.name} className="flex items-start gap-3 border-b border-line px-4 py-2.5 last:border-0">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium">{i.name}</p>
                  <p className="text-xs text-muted">{i.note}</p>
                </div>
                <Badge tone={i.status === "Simulated" ? "sim" : "ok"}>{i.status}</Badge>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="SLA policy" description="Targets measured from ticket creation" />
          <Table>
            <thead>
              <tr><Th>Priority</Th><Th>First response</Th><Th>Resolution</Th></tr>
            </thead>
            <tbody>
              {TICKET_PRIORITIES.slice().reverse().map((p) => (
                <tr key={p}>
                  <Td>{PRIORITY_LABEL[p]}</Td>
                  <Td className="tabular">{formatDuration(SLA_POLICY[p].responseMs)}</Td>
                  <Td className="tabular">{formatDuration(SLA_POLICY[p].resolutionMs)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <p className="px-4 py-2.5 text-xs text-muted">A ticket is “at risk” when less than 25% of its resolution window remains.</p>
        </Card>

        <Card>
          <CardHeader title="Role permissions" description="Enforced in every API route and again by database row-level security" />
          <Table>
            <thead>
              <tr><Th>Permission</Th><Th>Minimum role</Th></tr>
            </thead>
            <tbody>
              {Object.entries(PERMISSIONS).map(([p, r]) => (
                <tr key={p}>
                  <Td><code className="font-mono text-[12px]">{p}</code></Td>
                  <Td><Badge tone={r === "admin" ? "warn" : r === "technician" ? "info" : "neutral"}>{r}</Badge></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>
    </>
  );
}
