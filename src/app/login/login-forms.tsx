"use client";

import { ArrowRight, Eye, ShieldCheck, Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Field, Input, Notice } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/format";

const ACCOUNTS = [
  { account: "admin", name: "Alex Morgan", role: "Admin", icon: ShieldCheck, text: "Everything, plus approvals, audit log and system settings." },
  { account: "technician", name: "Sam Patel", role: "Technician", icon: Wrench, text: "Work tickets, run workflows, import diagnostics, use AI." },
  { account: "viewer", name: "Riley Chen", role: "Viewer", icon: Eye, text: "Read-only access to tickets, assets, KB and automation." },
] as const;

export function DemoLogin({ next }: { next: string }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signIn(account: (typeof ACCOUNTS)[number]["account"]) {
    setPending(account);
    setError(null);
    try {
      await api("/auth/demo-login", { body: { account } });
      router.replace(next);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Sign-in failed.");
      setPending(null);
    }
  }

  return (
    <div className="mt-5 flex flex-col gap-2">
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {ACCOUNTS.map(({ account, name, role, icon: Icon, text }) => (
        <button
          key={account}
          type="button"
          disabled={pending !== null}
          onClick={() => signIn(account)}
          className={cn(
            "group flex items-center gap-3 rounded-md border border-line px-3 py-2.5 text-left transition-colors hover:border-accent/50 hover:bg-surface-2 disabled:opacity-60",
            pending === account && "border-accent bg-accent-soft",
          )}
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-surface-2 text-fg-2 group-hover:text-accent">
            <Icon className="size-4" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium">
              {role} <span className="font-normal text-muted">· {name}</span>
            </span>
            <span className="block text-xs text-muted">{text}</span>
          </span>
          <ArrowRight className="size-4 text-muted group-hover:text-accent" aria-hidden />
        </button>
      ))}
    </div>
  );
}

export function PasswordLogin({ next }: { next: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/auth/login", { body: { email, password } });
      router.replace(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign-in failed.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-5 flex flex-col gap-3">
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Field label="Email" htmlFor="email">
        <Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Button type="submit" variant="primary" disabled={busy} className="mt-1">
        {busy ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
