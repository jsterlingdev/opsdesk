import { z } from "zod";
import { kbLinkSchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { json, parseJson, route } from "@/server/http/handler";
import { linkArticle } from "@/server/services/tickets";

export const POST = route<{ id: string }>(async (req, p) => {
  const { ctx } = await requirePermission("ticket.write");
  const { articleId } = await parseJson(req, kbLinkSchema);
  return json(await linkArticle(ctx, z.uuid().parse(p.id), articleId), { status: 201 });
});
