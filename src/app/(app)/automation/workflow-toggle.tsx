"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/format";

export function WorkflowToggle({ id, enabled, name, disabled }: { id: string; enabled: boolean; name: string; disabled: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(enabled);
  const [busy, setBusy] = useState(false);
  async function toggle() {
    setBusy(true);
    const next = !on;
    setOn(next);
    try {
      await api(`/workflows/${id}`, { method: "PATCH", body: { enabled: next } });
      router.refresh();
    } catch {
      setOn(!next);
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`${name} enabled`}
      title={disabled ? "Only admins can enable or disable workflows" : undefined}
      disabled={disabled || busy}
      onClick={toggle}
      className={cn("relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60", on ? "bg-accent" : "bg-surface-3")}
    >
      <span className={cn("inline-block size-4 rounded-full bg-white shadow transition-transform", on ? "translate-x-4.5" : "translate-x-0.5")} />
    </button>
  );
}
