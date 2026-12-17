import { duplicateCheckSchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { json, parseJson, route } from "@/server/http/handler";
import { findDuplicates } from "@/server/services/tickets";

export const POST = route(async (req) => {
  const { ctx } = await requirePermission("ticket.write");
  const input = await parseJson(req, duplicateCheckSchema);
  const candidates = await findDuplicates(ctx, input);
  return json({
    candidates: candidates.map((c) => ({
      score: Math.round(c.score * 100) / 100,
      ticket: { id: c.ticket.id, number: c.ticket.number, title: c.ticket.title, status: c.ticket.status, createdAt: c.ticket.createdAt, requesterName: c.ticket.requesterName },
    })),
  });
});
