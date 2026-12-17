import { z } from "zod";
import { kbArticleUpdateSchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { enforceRateLimit, json, parseJson, route } from "@/server/http/handler";
import { deleteArticle, getArticle, updateArticle } from "@/server/services/kb";

export const GET = route<{ id: string }>(async (_req, p) => {
  const { ctx } = await requirePermission("kb.read");
  return json(await getArticle(ctx, p.id));
});

export const PATCH = route<{ id: string }>(async (req, p) => {
  const { ctx, user } = await requirePermission("kb.write");
  enforceRateLimit("write", user.id);
  return json(await updateArticle(ctx, z.uuid().parse(p.id), await parseJson(req, kbArticleUpdateSchema, 128 * 1024)));
});

export const DELETE = route<{ id: string }>(async (_req, p) => {
  const { ctx } = await requirePermission("kb.delete");
  await deleteArticle(ctx, z.uuid().parse(p.id));
  return json({ ok: true });
});
