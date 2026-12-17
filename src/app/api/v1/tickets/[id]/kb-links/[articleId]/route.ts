import { z } from "zod";
import { requirePermission } from "@/server/auth/session";
import { json, route } from "@/server/http/handler";
import { unlinkArticle } from "@/server/services/tickets";

export const DELETE = route<{ id: string; articleId: string }>(async (_req, p) => {
  const { ctx } = await requirePermission("ticket.write");
  await unlinkArticle(ctx, z.uuid().parse(p.id), z.uuid().parse(p.articleId));
  return json({ ok: true });
});
