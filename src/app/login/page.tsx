import type { Metadata } from "next";
import { env } from "@/server/env";
import { DemoLogin, PasswordLogin } from "./login-forms";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/dashboard";
  const demo = env.dataMode === "memory";
  return (
    <div className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded bg-accent text-xs font-bold text-accent-fg" aria-hidden>
            OD
          </span>
          <span className="text-base font-semibold tracking-tight">OpsDesk</span>
        </div>
        <div className="rounded-lg border border-line bg-surface p-6 shadow-[var(--shadow)]">
          <h1 className="text-base font-semibold">Sign in</h1>
          {demo ? (
            <>
              <p className="mt-1 text-[13px] text-muted">
                This instance runs in demo mode with synthetic data for the fictional company Northwind. Choose a role to explore.
              </p>
              <DemoLogin next={next} />
            </>
          ) : (
            <>
              <p className="mt-1 text-[13px] text-muted">Use your OpsDesk account.</p>
              <PasswordLogin next={next} />
            </>
          )}
        </div>
        <p className="mt-4 text-center text-xs text-muted">
          {demo ? "Demo data resets when the server restarts. Integrations with directory, Microsoft 365 and endpoint tools are simulated." : "Access is logged."}
        </p>
      </div>
    </div>
  );
}
