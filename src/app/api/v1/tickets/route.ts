import { ticketCreateSchema, ticketQuerySchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { enforceRateLimit, json, parseJson, parseQuery, route } from "@/server/http/handler";
import { createTicket, listTickets } from "@/server/services/tickets";

export const GET = route(async (req) => {
  const { ctx, user } = await requirePermission("ticket.read");
  return json(await listTickets(ctx, parseQuery(req, ticketQuerySchema), user.id));
});

export const POST = route(async (req) => {
  const { ctx, user } = await requirePermission("ticket.write");
  enforceRateLimit("write", user.id);
  const ticket = await createTicket(ctx, await parseJson(req, ticketCreateSchema));
  return json(ticket, { status: 201 });
});
