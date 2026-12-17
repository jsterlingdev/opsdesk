import { engineConfig } from "@/server/automation/engine";

// Keep retry backoff fast and force the offline demo AI provider in tests.
engineConfig.backoffBaseMs = 1;
delete process.env.AI_PROVIDER;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
