"use client";

import { Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";

export function SchedulerButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function run() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ started: { workflow: string; status: string }[] }>("/cron/tick", { method: "POST" });
      setMsg(r.started.length ? `Started ${r.started.map((s) => `${s.workflow} (${s.status})`).join(", ")}` : "No scheduled workflows were due.");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : "Scheduler failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="flex items-center gap-2">
      {msg ? <span className="max-w-xs truncate text-xs text-muted" role="status" title={msg}>{msg}</span> : null}
      <Button onClick={run} disabled={busy} title="Runs any scheduled workflow that is due now. In production this is called hourly by Vercel Cron.">
        <Play className="size-3.5" aria-hidden /> {busy ? "Running…" : "Run scheduler"}
      </Button>
    </span>
  );
}
