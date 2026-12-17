import "server-only";

const DEV_SESSION_SECRET = "opsdesk-demo-only-secret-change-me-in-production-000000";

export type DataMode = "memory" | "supabase";
export type AiProviderName = "demo" | "anthropic" | "openai";

function read(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

export const env = {
  get dataMode(): DataMode {
    return read("NEXT_PUBLIC_SUPABASE_URL") && read("NEXT_PUBLIC_SUPABASE_ANON_KEY") ? "supabase" : "memory";
  },
  get supabaseUrl() {
    return read("NEXT_PUBLIC_SUPABASE_URL");
  },
  get supabaseAnonKey() {
    return read("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  },
  get supabaseServiceRoleKey() {
    return read("SUPABASE_SERVICE_ROLE_KEY");
  },
  get sessionSecret(): string {
    const s = read("SESSION_SECRET");
    if (s && s.length >= 32) return s;
    if (process.env.NODE_ENV === "production" && this.dataMode === "supabase") {
      throw new Error("SESSION_SECRET (32+ characters) is required in production.");
    }
    return DEV_SESSION_SECRET;
  },
  get usingDefaultSessionSecret(): boolean {
    const s = read("SESSION_SECRET");
    return !s || s.length < 32;
  },
  get cronSecret() {
    return read("CRON_SECRET");
  },
  get aiProvider(): AiProviderName {
    const p = read("AI_PROVIDER")?.toLowerCase();
    if (p === "anthropic" && read("ANTHROPIC_API_KEY")) return "anthropic";
    if (p === "openai" && read("OPENAI_API_KEY")) return "openai";
    return "demo";
  },
  get requestedAiProvider(): string {
    return read("AI_PROVIDER")?.toLowerCase() ?? "demo";
  },
  get anthropicModel() {
    return read("ANTHROPIC_MODEL") ?? "claude-opus-5-5";
  },
  get openaiModel() {
    return read("OPENAI_MODEL") ?? "gpt-5-mini";
  },
  get aiTimeoutMs(): number {
    const n = Number(read("AI_TIMEOUT_MS"));
    return Number.isFinite(n) && n >= 1000 && n <= 120_000 ? n : 20_000;
  },
};
