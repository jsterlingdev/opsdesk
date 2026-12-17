"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { initials } from "@/lib/format";
import type { Role } from "@/lib/types";

const ROLE_LABEL: Record<Role, string> = { admin: "Admin", technician: "Technician", viewer: "Viewer" };

export function UserMenu({ name, email, role }: { name: string; email: string; role: Role }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
    router.refresh();
  }
  return (
    <div className="flex items-center gap-2.5 rounded-md border border-line bg-surface px-2.5 py-2">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent" aria-hidden>
        {initials(name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium" title={email}>
          {name}
        </p>
        <p className="text-[11px] text-muted">{ROLE_LABEL[role]}</p>
      </div>
      <button type="button" onClick={signOut} disabled={busy} className="grid size-7 place-items-center rounded text-muted hover:bg-surface-2 hover:text-fg" aria-label="Sign out" title="Sign out">
        <LogOut className="size-4" aria-hidden />
      </button>
    </div>
  );
}
