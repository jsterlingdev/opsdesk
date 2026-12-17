import { z } from "zod";
import { ticketUpdateSchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { enforceRateLimit, json, parseJson, route } from "@/server/http/handler";
import { getTicketDetail, updateTicket } from "@/server/services/tickets";

const id = z.uuid();

export const GET = route<{ id: string }>(async (_req, p) => {
  const { ctx } = await requirePermission("ticket.read");
  return json(await getTicketDetail(ctx, id.parse(p.id)));
});

export const PATCH = route<{ id: string }>(async (req, p) => {
  const { ctx, user } = await requirePermission("ticket.write");
  enforceRateLimit("write", user.id);
  return json(await updateTicket(ctx, id.parse(p.id), await parseJson(req, ticketUpdateSchema)));
});
