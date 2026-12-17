"use client";

import { Check, RotateCcw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Textarea } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";
import type { WorkflowRun } from "@/lib/types";

export function RunActions({ runId, canApprove, approveBlockedReason, canRetry }: { runId: string; canApprove: boolean; approveBlockedReason: string | null; canRetry: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function act(kind: "approve" | "reject" | "retry") {
    setBusy(kind);
    setError(null);
    try {
      const res = await api<{ run: WorkflowRun }>(`/runs/${runId}/${kind}`, { body: kind === "reject" ? { reason } : {} });
      if (kind === "retry") router.push(`/automation/runs/${res.run.id}`);
      setRejecting(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Action failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap gap-2">
        {approveBlockedReason ? <span className="self-center text-xs text-muted">{approveBlockedReason}</span> : null}
        {canApprove ? (
          <>
            <Button variant="danger" onClick={() => setRejecting((r) => !r)} disabled={busy !== null}>
              <X className="size-3.5" aria-hidden /> Reject
            </Button>
            <Button variant="primary" onClick={() => act("approve")} disabled={busy !== null}>
              <Check className="size-3.5" aria-hidden /> {busy === "approve" ? "Running…" : "Approve & run"}
            </Button>
          </>
        ) : null}
        {canRetry ? (
          <Button onClick={() => act("retry")} disabled={busy !== null}>
            <RotateCcw className="size-3.5" aria-hidden /> Retry
          </Button>
        ) : null}
      </div>
      {rejecting ? (
        <div className="flex w-80 max-w-full flex-col gap-2 rounded-md border border-line bg-surface p-3">
          <label htmlFor="reject-reason" className="text-xs font-medium text-fg-2">Reason (shared with the requester)</label>
          <Textarea id="reject-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          <Button size="sm" variant="danger" disabled={reason.trim().length < 3 || busy !== null} onClick={() => act("reject")} className="self-end">
            Reject run
          </Button>
        </div>
      ) : null}
      {error ? <p className="text-xs text-bad" role="alert">{error}</p> : null}
    </div>
  );
}
