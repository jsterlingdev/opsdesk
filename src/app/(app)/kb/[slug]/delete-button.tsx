"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";

export function DeleteArticleButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function onDelete() {
    if (!window.confirm(`Delete “${title}”? Links from tickets are removed too. This cannot be undone.`)) return;
    setBusy(true);
    try {
      await api(`/kb/${id}`, { method: "DELETE" });
      router.push("/kb");
      router.refresh();
    } catch (e) {
      window.alert(e instanceof ApiError ? e.message : "Delete failed.");
      setBusy(false);
    }
  }
  return (
    <Button variant="danger" onClick={onDelete} disabled={busy}>
      Delete
    </Button>
  );
}
