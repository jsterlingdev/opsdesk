"use client";

import { FileJson } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { HealthBadge } from "@/components/status";
import { Button, Card, CardHeader, Notice, Textarea } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";
import type { AssetHealth, DiagnosticFinding } from "@/lib/types";

type Result = {
  report: { id: string; healthScore: number; findings: DiagnosticFinding[]; collectedAt: string };
  asset: { id: string; name: string; health: AssetHealth; created: boolean };
  alertsRaised: number;
};

export function DiagnosticImport() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function loadFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) {
      setError(new ApiError(413, "too_large", "Report is larger than 2 MB."));
      return;
    }
    setText(await f.text());
    setResult(null);
    setError(null);
  }

  async function loadSample() {
    const res = await fetch("/samples/diagnostic-sample.json");
    const sample = await res.json();
    sample.collectedAt = new Date().toISOString();
    sample.consent.grantedAt = new Date(Date.now() - 15_000).toISOString();
    setText(JSON.stringify(sample, null, 2));
    setResult(null);
    setError(null);
  }

  async function submit() {
    setBusy(true);
    setError(null);
    setResult(null);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      setError(new ApiError(400, "invalid_json", "This isn't valid JSON."));
      setBusy(false);
      return;
    }
    try {
      setResult(await api<Result>("/diagnostics/import", { body }));
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, "error", "Import failed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Import a report"
        description="Paste the JSON or choose the file. Reports are validated against the opsdesk.diagnostic/v1 schema."
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={loadSample}>Load sample</Button>
            <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 text-xs font-medium hover:bg-surface-2">
              <FileJson className="size-3.5" aria-hidden /> Choose file
              <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => loadFile(e.target.files?.[0])} />
            </label>
          </>
        }
      />
      <div className="flex flex-col gap-3 p-4">
        <label htmlFor="diag-json" className="sr-only">Diagnostic report JSON</label>
        <Textarea id="diag-json" rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder='{ "schema": "opsdesk.diagnostic/v1", ... }' className="font-mono text-[12px]" spellCheck={false} />
        {error ? (
          <Notice tone="bad" title={error.message}>
            {error.issues.length ? (
              <ul className="mt-1 list-disc pl-4 text-xs">
                {error.issues.slice(0, 8).map((i, n) => <li key={n}><code className="font-mono">{i.path || "(root)"}</code>: {i.message}</li>)}
              </ul>
            ) : null}
          </Notice>
        ) : null}
        {result ? (
          <Notice tone={result.asset.health === "healthy" ? "ok" : result.asset.health === "warning" ? "warn" : "bad"} title={`Imported for ${result.asset.name}${result.asset.created ? " (new asset created)" : ""} — score ${result.report.healthScore}/100`}>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <HealthBadge health={result.asset.health} />
              <span>{result.report.findings.length} finding{result.report.findings.length === 1 ? "" : "s"} · {result.alertsRaised} alert{result.alertsRaised === 1 ? "" : "s"} raised</span>
              <Link href={`/assets/${result.asset.id}`} className="text-accent hover:underline">Open device</Link>
              <Link href="/automation/runs" className="text-accent hover:underline">See triggered workflows</Link>
            </div>
          </Notice>
        ) : null}
        <div className="flex justify-end">
          <Button variant="primary" onClick={submit} disabled={busy || !text.trim()}>{busy ? "Importing…" : "Import report"}</Button>
        </div>
      </div>
    </Card>
  );
}
