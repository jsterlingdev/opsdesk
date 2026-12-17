"use client";

import { Search, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/format";
import { Input, Select } from "./ui/primitives";

export interface FilterDef {
  name: string;
  label: string;
  options: { value: string; label: string }[];
}

/** URL-driven filters: every change updates the query string, so filtered views can be bookmarked and shared. */
export function FilterBar({ values, filters, searchPlaceholder, className }: { values: Record<string, string>; filters: FilterDef[]; searchPlaceholder?: string; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState(values.q ?? "");
  const [pending, start] = useTransition();
  const first = useRef(true);

  function apply(patch: Record<string, string | undefined>) {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...values, ...patch })) if (v) next.set(k, v);
    if (!("page" in patch)) next.delete("page");
    start(() => router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false }));
  }

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => apply({ q: q.trim() || undefined }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const active = filters.some((f) => values[f.name]) || Boolean(values.q);

  return (
    <div className={cn("flex flex-wrap items-center gap-2", pending && "opacity-80", className)} role="search">
      {searchPlaceholder ? (
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchPlaceholder} aria-label={searchPlaceholder} className="pl-8" />
        </div>
      ) : null}
      {filters.map((f) => (
        <Select key={f.name} aria-label={f.label} value={values[f.name] ?? ""} onChange={(e) => apply({ [f.name]: e.target.value || undefined })} className="w-full min-w-36 sm:w-auto!">
          <option value="">{f.label}</option>
          {f.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      ))}
      {active ? (
        <button
          type="button"
          onClick={() => {
            setQ("");
            start(() => router.replace(pathname, { scroll: false }));
          }}
          className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted hover:bg-surface-2 hover:text-fg"
        >
          <X className="size-3.5" aria-hidden /> Clear
        </button>
      ) : null}
    </div>
  );
}
