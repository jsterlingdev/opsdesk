"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { Role } from "@/lib/types";
import { Nav } from "./nav";
import { NotificationsMenu } from "./notifications";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";

interface ShellProps {
  user: { name: string; email: string; role: Role };
  pendingApprovals: number;
  modeLabel: string;
  aiLabel: string;
  children: ReactNode;
}

function Logo() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2 px-1">
      <span className="grid size-6 place-items-center rounded bg-accent text-[11px] font-bold text-accent-fg" aria-hidden>
        OD
      </span>
      <span className="text-[14px] font-semibold tracking-tight">OpsDesk</span>
    </Link>
  );
}

export function AppShell({ user, pendingApprovals, modeLabel, aiLabel, children }: ShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const sidebar = (
    <div className="flex h-full flex-col gap-4 p-3">
      <div className="flex h-8 items-center justify-between">
        <Logo />
      </div>
      <Nav role={user.role} pendingApprovals={pendingApprovals} onNavigate={() => setMobileOpen(false)} />
      <div className="mt-auto flex flex-col gap-3">
        <div className="rounded-md border border-line px-2.5 py-2 text-[11px] text-muted">
          <p>
            Data: <span className="text-fg-2">{modeLabel}</span>
          </p>
          <p>
            AI: <span className="text-fg-2">{aiLabel}</span>
          </p>
        </div>
        <UserMenu {...user} />
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 border-r border-line bg-surface lg:block">{sidebar}</aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} aria-hidden />
          <aside className="animate-in absolute inset-y-0 left-0 w-64 border-r border-line bg-surface">
            <button type="button" onClick={() => setMobileOpen(false)} className="absolute top-3 right-3 grid size-8 place-items-center rounded-md text-muted hover:bg-surface-2" aria-label="Close navigation">
              <X className="size-4" aria-hidden />
            </button>
            {sidebar}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-line bg-bg/90 px-4 backdrop-blur lg:px-6">
          <button type="button" onClick={() => setMobileOpen(true)} className="grid size-8 place-items-center rounded-md text-fg-2 hover:bg-surface-2 lg:hidden" aria-label="Open navigation">
            <Menu className="size-4" aria-hidden />
          </button>
          <div className="lg:hidden">
            <Logo />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <NotificationsMenu />
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 lg:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
