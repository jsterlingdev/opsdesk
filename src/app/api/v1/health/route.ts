import { aiStatus } from "@/server/ai/tasks";
import { env } from "@/server/env";
import { json, route } from "@/server/http/handler";

export const GET = route(async () => json({ status: "ok", mode: env.dataMode, ai: aiStatus() }));
