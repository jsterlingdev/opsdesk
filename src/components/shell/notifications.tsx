"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { cn, relativeTime } from "@/lib/format";
import type { Notification } from "@/lib/types";

type Item = Notification & { read: boolean };

export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await api<{ items: Item[] }>("/notifications");
      setItems(res.items);
    } catch {
      setItems((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const unread = items?.filter((i) => !i.read).length ?? 0;

  async function markAll() {
    await api("/notifications/read", { body: { all: true } });
    await load();
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          if (!open) void load();
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative grid size-8 place-items-center rounded-md text-fg-2 hover:bg-surface-2 hover:text-fg"
      >
        <Bell className="size-4" aria-hidden />
        {unread > 0 ? <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-bad ring-2 ring-surface" aria-hidden /> : null}
      </button>
      {open ? (
        <div role="dialog" aria-label="Notifications" className="animate-in absolute right-0 z-40 mt-1 w-[min(22rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface shadow-lg">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <p className="text-[13px] font-semibold">Notifications</p>
            {unread > 0 ? (
              <button type="button" onClick={markAll} className="text-xs text-accent hover:underline">
                Mark all read
              </button>
            ) : null}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {items === null ? (
              <li className="px-3 py-6 text-center text-xs text-muted">Loading…</li>
            ) : items.length === 0 ? (
              <li className="px-3 py-6 text-center text-xs text-muted">You&apos;re all caught up.</li>
            ) : (
              items.slice(0, 30).map((n) => {
                const body = (
                  <>
                    <div className="flex items-start gap-2">
                      <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-accent")} aria-hidden />
                      <div className="min-w-0">
                        <p className={cn("text-[13px]", n.read ? "text-fg-2" : "font-medium text-fg")}>{n.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted">{n.body}</p>
                        <p className="mt-1 text-[11px] text-muted">{relativeTime(n.createdAt)}</p>
                      </div>
                    </div>
                  </>
                );
                return (
                  <li key={n.id} className="border-b border-line last:border-0">
                    {n.link ? (
                      <Link href={n.link} onClick={() => setOpen(false)} className="block px-3 py-2.5 hover:bg-surface-2">
                        {body}
                      </Link>
                    ) : (
                      <div className="px-3 py-2.5">{body}</div>
                    )}
                  </li>
                );
              })
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
