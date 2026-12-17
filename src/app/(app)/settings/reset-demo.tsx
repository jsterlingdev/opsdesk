"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/primitives";
import { api } from "@/lib/api-client";

export function ResetDemoButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function reset() {
    if (!window.confirm("Reset all demo data to the original dataset? Changes made by anyone using this instance are discarded.")) return;
    setBusy(true);
    await api("/admin/reset-demo", { method: "POST" }).catch(() => undefined);
    setBusy(false);
    router.refresh();
  }
  return (
    <Button variant="danger" size="sm" onClick={reset} disabled={busy}>
      {busy ? "Resetting…" : "Reset demo data"}
    </Button>
  );
}
