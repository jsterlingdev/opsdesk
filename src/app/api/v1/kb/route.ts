import { kbArticleSchema, kbQuerySchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { enforceRateLimit, json, parseJson, parseQuery, route } from "@/server/http/handler";
import { createArticle, listArticles } from "@/server/services/kb";

export const GET = route(async (req) => {
  const { ctx } = await requirePermission("kb.read");
  return json({ items: await listArticles(ctx, parseQuery(req, kbQuerySchema)) });
});

export const POST = route(async (req) => {
  const { ctx, user } = await requirePermission("kb.write");
  enforceRateLimit("write", user.id);
  return json(await createArticle(ctx, await parseJson(req, kbArticleSchema, 128 * 1024)), { status: 201 });
});
