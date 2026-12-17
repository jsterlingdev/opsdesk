import { describe, expect, it } from "vitest";
import { ticketQuerySchema } from "@/lib/schemas";
import { addComment, canTransition, createTicket, findDuplicates, getTicketDetail, linkArticle, listTickets, updateTicket } from "@/server/services/tickets";
import { ctxFor, FIXED_NOW, seededStore } from "../support/fixtures";

const base = { requesterName: "Priya Shah", requesterEmail: "Priya.Shah@northwind.example" };

describe("ticket lifecycle", () => {
  it("creates a ticket with AI triage, SLA target, events and audit entry", async () => {
    const store = seededStore();
    const ctx = await ctxFor(store, "technician");
    const t = await createTicket(ctx, { ...base, title: "Printer on 3rd floor shows offline", description: "The printer queue shows offline for the whole team since this morning." });

    expect(t.category).toBe("printing");
    expect(t.aiTriage?.provider).toBe("demo");
    expect(t.status).toBe("new");
    expect(t.requesterEmail).toBe("priya.shah@northwind.example");
    expect(new Date(t.slaDueAt).getTime()).toBeGreaterThan(FIXED_NOW.getTime());
    expect(t.number).toBeGreaterThan(1000);

    const detail = await getTicketDetail(ctx, t.id);
    expect(detail.events.map((e) => e.type)).toEqual(["created", "ai_triaged"]);
    expect(await store.auditLog.findOne({ action: "ticket.create", entityId: t.id })).not.toBeNull();
  });

  it("respects explicitly supplied category and priority", async () => {
    const ctx = await ctxFor(seededStore(), "technician");
    const t = await createTicket(ctx, { ...base, title: "Printer jam on floor two", description: "Paper jam warning will not clear.", category: "hardware", priority: "low" });
    expect([t.category, t.priority]).toEqual(["hardware", "low"]);
    expect(t.aiTriage).toBeNull();
  });

  it("requires resolution notes to resolve and records first response", async () => {
    const ctx = await ctxFor(seededStore(), "technician");
    const t = await createTicket(ctx, { ...base, title: "Teams camera not working", description: "Camera light stays off in meetings.", category: "email_collaboration", priority: "medium" });

    await expect(updateTicket(ctx, t.id, { status: "resolved" })).rejects.toMatchObject({ status: 400 });

    const assigned = await updateTicket(ctx, t.id, { assigneeId: ctx.actor.id });
    expect(assigned.status).toBe("open");

    const resolved = await updateTicket(ctx, t.id, { status: "resolved", resolutionNotes: "Another app held the camera; closed Zoom." });
    expect(resolved.resolvedAt).toBe(FIXED_NOW.toISOString());
    expect(resolved.firstResponseAt).not.toBeNull();

    const reopened = await updateTicket(ctx, t.id, { status: "open" });
    expect(reopened.resolvedAt).toBeNull();
  });

  it("rejects invalid transitions and viewer assignees", async () => {
    const store = seededStore();
    const ctx = await ctxFor(store, "technician");
    const t = await createTicket(ctx, { ...base, title: "Laptop fan very loud", description: "Fan runs constantly at full speed.", category: "hardware", priority: "low" });
    await updateTicket(ctx, t.id, { status: "resolved", resolutionNotes: "Cleaned vents." });
    await expect(updateTicket(ctx, t.id, { status: "in_progress" })).rejects.toMatchObject({ status: 409 });
    expect(canTransition("closed", "resolved")).toBe(false);

    const viewer = (await store.profiles.list({ where: { role: "viewer" } }))[0]!;
    await expect(updateTicket(ctx, t.id, { assigneeId: viewer.id })).rejects.toMatchObject({ status: 400 });
  });

  it("moves the SLA target when priority changes", async () => {
    const ctx = await ctxFor(seededStore(), "technician");
    const t = await createTicket(ctx, { ...base, title: "Outlook slow to open", description: "Takes several minutes to start.", category: "email_collaboration", priority: "low" });
    const up = await updateTicket(ctx, t.id, { priority: "critical" });
    expect(new Date(up.slaDueAt).getTime() - new Date(t.createdAt).getTime()).toBe(4 * 3_600_000);
  });

  it("sets first response on the first public comment only", async () => {
    const store = seededStore();
    const ctx = await ctxFor(store, "technician");
    const t = await createTicket(ctx, { ...base, title: "Monitor flickering at desk", description: "External monitor flickers every few seconds.", category: "hardware", priority: "low" });
    await addComment(ctx, t.id, { body: "Internal: check license", internal: true });
    expect((await store.tickets.get(t.id))!.firstResponseAt).toBeNull();
    await addComment(ctx, t.id, { body: "Hi Priya, on it.", internal: false });
    expect((await store.tickets.get(t.id))!.firstResponseAt).toBe(FIXED_NOW.toISOString());
  });

  it("links KB articles idempotently", async () => {
    const store = seededStore();
    const ctx = await ctxFor(store, "technician");
    const t = (await store.tickets.list({ limit: 1 }))[0]!;
    const a = (await store.kbArticles.list({ limit: 1 }))[0]!;
    await linkArticle(ctx, t.id, a.id);
    await linkArticle(ctx, t.id, a.id);
    expect(await store.ticketKbLinks.count({ where: { ticketId: t.id, articleId: a.id } })).toBe(1);
  });
});

describe("ticket search and filters", () => {
  it("filters by status group, priority and text, and paginates", async () => {
    const store = seededStore();
    const ctx = await ctxFor(store, "technician");
    const open = await listTickets(ctx, ticketQuerySchema.parse({ status: "open_all", pageSize: 100 }));
    expect(open.items.every((t) => ["new", "open", "in_progress", "pending"].includes(t.status))).toBe(true);

    const vpn = await listTickets(ctx, ticketQuerySchema.parse({ q: "vpn" }));
    expect(vpn.total).toBeGreaterThan(0);
    expect(vpn.items.every((t) => `${t.title} ${t.description}`.toLowerCase().includes("vpn"))).toBe(true);

    const p1 = await listTickets(ctx, ticketQuerySchema.parse({ pageSize: 5, page: 1 }));
    const p2 = await listTickets(ctx, ticketQuerySchema.parse({ pageSize: 5, page: 2 }));
    expect(p1.items).toHaveLength(5);
    expect(p1.items[0]!.id).not.toBe(p2.items[0]!.id);
    expect(p1.items[0]!.createdAt >= p1.items[4]!.createdAt).toBe(true);
  });

  it("sorts by priority with critical first", async () => {
    const ctx = await ctxFor(seededStore(), "technician");
    const res = await listTickets(ctx, ticketQuerySchema.parse({ sort: "priority", pageSize: 100 }));
    const rank = { critical: 0, high: 1, medium: 2, low: 3 };
    const ranks = res.items.map((t) => rank[t.priority]);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });
});

describe("duplicate detection", () => {
  it("finds a similar open ticket and ignores unrelated ones", async () => {
    const store = seededStore();
    const ctx = await ctxFor(store, "technician");
    const original = await createTicket(ctx, {
      ...base,
      title: "VPN disconnects every few minutes",
      description: "GlobalProtect VPN drops every five minutes while I am on Teams calls from home.",
      category: "network",
      priority: "medium",
    });
    const dupes = await findDuplicates(ctx, { title: "VPN keeps disconnecting", description: "My GlobalProtect VPN drops every few minutes during calls." });
    const match = dupes.find((d) => d.ticket.id === original.id);
    expect(match).toBeDefined();
    expect(match!.score).toBeGreaterThan(0.42);
    expect(dupes.every((d) => /vpn/i.test(d.ticket.title))).toBe(true);

    const none = await findDuplicates(ctx, { title: "Request: new ergonomic chair", description: "Facilities asked me to log this for a standing desk." });
    expect(none.find((d) => d.ticket.id === original.id)).toBeUndefined();

    const excluded = await findDuplicates(ctx, { title: original.title, description: original.description, excludeId: original.id });
    expect(excluded.find((d) => d.ticket.id === original.id)).toBeUndefined();
  });
});
