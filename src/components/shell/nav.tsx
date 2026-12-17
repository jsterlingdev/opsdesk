"use client";

import { Bot, BookOpen, Boxes, ClipboardList, Gauge, ScrollText, Settings, Stethoscope, Ticket, Workflow } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Role } from "@/lib/types";
import { cn } from "@/lib/format";

const ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: Gauge, min: "viewer" },
  { href: "/tickets", label: "Tickets", icon: Ticket, min: "viewer" },
  { href: "/kb", label: "Knowledge base", icon: BookOpen, min: "viewer" },
  { href: "/assets", label: "Assets", icon: Boxes, min: "viewer" },
  { href: "/diagnostics", label: "Diagnostics", icon: Stethoscope, min: "viewer" },
  { href: "/automation", label: "Automation", icon: Workflow, min: "viewer" },
  { href: "/assistant", label: "AI assistant", icon: Bot, min: "technician" },
  { href: "/audit", label: "Audit log", icon: ScrollText, min: "admin" },
  { href: "/settings", label: "System", icon: Settings, min: "viewer" },
] as const;

const RANK: Record<Role, number> = { viewer: 0, technician: 1, admin: 2 };

export function Nav({ role, pendingApprovals, onNavigate }: { role: Role; pendingApprovals: number; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {ITEMS.filter((i) => RANK[role] >= RANK[i.min]).map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors",
              active ? "bg-surface-3 font-medium text-fg" : "text-fg-2 hover:bg-surface-2 hover:text-fg",
            )}
          >
            <Icon className={cn("size-4", active ? "text-accent" : "text-muted")} aria-hidden />
            <span className="flex-1">{item.label}</span>
            {item.href === "/automation" && pendingApprovals > 0 ? (
              <span className="rounded bg-warn-soft px-1.5 text-[11px] font-medium text-warn tabular" title="Runs awaiting approval">
                {pendingApprovals}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

export function NavIcon() {
  return <ClipboardList className="size-4" aria-hidden />;
}
