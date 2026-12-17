import { Stethoscope } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardHeader, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { cn, formatDateTime } from "@/lib/format";
import { requirePageUser } from "@/server/auth/page";
import { DiagnosticImport } from "./diagnostic-import";

export const metadata: Metadata = { title: "Diagnostics" };

export default async function DiagnosticsPage() {
  const { ctx, can } = await requirePageUser();
  const reports = await ctx.store.diagnostics.list({ orderBy: [{ field: "collectedAt", dir: "desc" }], limit: 50 });

  return (
    <>
      <PageHeader title="Device diagnostics" description="Import reports from the OpsDesk diagnostic utility. Each report updates the device's health, raises or clears alerts and can trigger workflows." />
      <div className="grid gap-3 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-3 xl:col-span-2">
          {can("diagnostic.import") ? <DiagnosticImport /> : null}
          <Card>
            <CardHeader title="Recent reports" description={`${reports.length} most recent`} />
            {reports.length ? (
              <Table>
                <thead>
                  <tr>
                    <Th>Device</Th>
                    <Th>Collected</Th>
                    <Th>Score</Th>
                    <Th className="hidden md:table-cell">Findings</Th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-2">
                      <Td>
                        <Link href={`/assets/${r.assetId}`} className="font-mono text-[12.5px] font-medium hover:text-accent">{r.hostname}</Link>
                      </Td>
                      <Td className="text-xs text-fg-2">{formatDateTime(r.collectedAt)}</Td>
                      <Td>
                        <span className={cn("font-semibold tabular", r.healthScore >= 80 ? "text-ok" : r.healthScore >= 60 ? "text-warn" : "text-bad")}>{r.healthScore}</span>
                      </Td>
                      <Td className="hidden max-w-md truncate text-xs text-fg-2 md:table-cell">{r.findings.length ? r.findings.map((f) => f.code).join(", ") : "None"}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            ) : (
              <EmptyState icon={<Stethoscope className="size-6" />} title="No reports yet" />
            )}
          </Card>
        </div>
        <Card className="self-start">
          <CardHeader title="Collecting a report" description="Windows, macOS or Linux · Python 3.10+" />
          <div className="space-y-3 p-4 text-[13px] text-fg-2">
            <p>The utility is read-only. It asks for consent, collects system, hardware, storage and network health, and writes JSON. It does not read files, browser data, passwords or tokens.</p>
            <pre className="overflow-x-auto rounded-md border border-line bg-surface-2 p-3 font-mono text-[11.5px] text-fg">{`py -m pip install psutil   # optional, more detail
py diagnostics\\opsdesk_diag.py --output report.json`}</pre>
            <p>
              Add <code className="font-mono text-xs">--include-software</code> to read the installed-programs list from the registry (read-only). Network checks only contact the hosts in the allowlist printed before consent.
            </p>
            <p>
              See <code className="font-mono text-xs">diagnostics/README.md</code> in the repository for setup, flags and a sample report.
            </p>
          </div>
        </Card>
      </div>
    </>
  );
}
