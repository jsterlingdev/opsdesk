import { AppShell } from "@/components/shell/app-shell";
import { aiStatus } from "@/server/ai/tasks";
import { requirePageUser } from "@/server/auth/page";
import { env } from "@/server/env";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { user, ctx } = await requirePageUser();
  const pendingApprovals = await ctx.store.workflowRuns.count({ where: { status: "pending_approval" } });
  const ai = aiStatus();
  return (
    <AppShell
      user={{ name: user.fullName, email: user.email, role: user.role }}
      pendingApprovals={pendingApprovals}
      modeLabel={env.dataMode === "memory" ? "Demo (in-memory)" : "Supabase"}
      aiLabel={ai.provider === "demo" ? "Offline demo" : `${ai.provider === "anthropic" ? "Anthropic" : "OpenAI"} · ${ai.model}`}
    >
      {children}
    </AppShell>
  );
}
