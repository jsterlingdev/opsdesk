import { z } from "zod";
import { commentSchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { enforceRateLimit, json, parseJson, route } from "@/server/http/handler";
import { addComment } from "@/server/services/tickets";

export const POST = route<{ id: string }>(async (req, p) => {
  const { ctx, user } = await requirePermission("ticket.write");
  enforceRateLimit("write", user.id);
  return json(await addComment(ctx, z.uuid().parse(p.id), await parseJson(req, commentSchema)), { status: 201 });
});
