import { beforeEach, describe, expect, it } from "vitest";
import { POST as demoLogin } from "@/app/api/v1/auth/demo-login/route";
import { POST as logout } from "@/app/api/v1/auth/logout/route";
import { GET as health } from "@/app/api/v1/health/route";
import { GET as listTickets, POST as createTicket } from "@/app/api/v1/tickets/route";
import { GET as getTicket, PATCH as patchTicket } from "@/app/api/v1/tickets/[id]/route";
import { POST as ticketAi } from "@/app/api/v1/tickets/[id]/ai/route";
import { DELETE as deleteKb } from "@/app/api/v1/kb/[id]/route";
import { GET as auditLog } from "@/app/api/v1/audit/route";
import { POST as requestRun } from "@/app/api/v1/workflows/[id]/runs/route";
import { POST as approveRun } from "@/app/api/v1/runs/[id]/approve/route";
import { GET as exportAssets } from "@/app/api/v1/assets/export/route";
import { POST as importDiagnostic } from "@/app/api/v1/diagnostics/import/route";
import { POST as cronTick } from "@/app/api/v1/cron/tick/route";
import { POST as assistant } from "@/app/api/v1/assistant/route";
import { getMemoryStore, resetMemoryStore } from "@/server/data";
import { resetRateLimits } from "@/server/http/rate-limit";
import sample from "../../diagnostics/samples/sample-report.json";
import { cookieJar } from "../support/next-headers";

type Role = "admin" | "technician" | "viewer";
const BASE = "http://localhost/api/v1";
const noParams = { params: Promise.resolve({}) } as never;
const withParams = (p: Record<string, string>) => ({ params: Promise.resolve(p) }) as never;

function req(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  return new Request(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers: { "content-type": "application/json", ...init.headers },
    body: init.body === undefined ? undefined : typeof init.body === "string" ? init.body : JSON.stringify(init.body),
  });
}

async function signIn(role: Role) {
  cookieJar.clear();
  const res = await demoLogin(req("/auth/demo-login", { method: "POST", body: { account: role } }), noParams);
  expect(res.status).toBe(200);
}

async function body(res: Response) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- response bodies are asserted field by field
  return res.json() as Promise<Record<string, any>>;
}

beforeEach(() => {
  resetMemoryStore();
  resetRateLimits();
  cookieJar.clear();
});

describe("authentication and authorization", () => {
  it("health is public", async () => {
    const res = await health(req("/health"), noParams);
    expect(res.status).toBe(200);
    expect((await body(res)).status).toBe("ok");
  });

  it("rejects anonymous requests with 401", async () => {
    const res = await listTickets(req("/tickets"), noParams);
    expect(res.status).toBe(401);
    expect((await body(res)).error.code).toBe("unauthenticated");
  });

  it("rejects an unknown demo account", async () => {
    const res = await demoLogin(req("/auth/demo-login", { method: "POST", body: { account: "root" } }), noParams);
    expect(res.status).toBe(400);
  });

  it("rejects a forged session cookie", async () => {
    await signIn("viewer");
    const real = cookieJar.get("opsdesk_session")!;
    const [payload] = real.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), uid: "00000000-0000-4000-8000-000000000001" })).toString("base64url");
    const { cookies } = await import("../support/next-headers");
    (await cookies()).set("opsdesk_session", `${forged}.${real.split(".")[1]}`);
    expect((await listTickets(req("/tickets"), noParams)).status).toBe(401);
  });

  it("viewers can read but not write", async () => {
    await signIn("viewer");
    expect((await listTickets(req("/tickets"), noParams)).status).toBe(200);
    const res = await createTicket(req("/tickets", { method: "POST", body: { title: "Printer jam", description: "Paper stuck in tray 2", requesterName: "Eve Stone", requesterEmail: "e@northwind.example" } }), noParams);
    expect(res.status).toBe(403);
  });

  it("only admins can delete KB articles or read the audit log", async () => {
    await signIn("technician");
    const article = (await getMemoryStore().kbArticles.list({ limit: 1 }))[0];
    expect((await deleteKb(req(`/kb/${article.id}`, { method: "DELETE" }), withParams({ id: article.id }))).status).toBe(403);
    expect((await auditLog(req("/audit"), noParams)).status).toBe(403);
    await signIn("admin");
    expect((await auditLog(req("/audit"), noParams)).status).toBe(200);
  });

  it("logout ends the session", async () => {
    await signIn("technician");
    await logout(req("/auth/logout", { method: "POST" }), noParams);
    expect((await listTickets(req("/tickets"), noParams)).status).toBe(401);
  });
});

describe("tickets API", () => {
  it("validates input and returns field-level issues", async () => {
    await signIn("technician");
    const res = await createTicket(req("/tickets", { method: "POST", body: { title: "", description: "x" } }), noParams);
    expect(res.status).toBe(400);
    const { error } = await body(res);
    expect(error.code).toBe("validation_error");
    expect(error.issues.map((i: { path: string }) => i.path)).toContain("title");
  });

  it("rejects malformed JSON", async () => {
    await signIn("technician");
    const res = await createTicket(req("/tickets", { method: "POST", body: "{not json" }), noParams);
    expect(res.status).toBe(400);
  });

  it("creates, reads and updates a ticket, writing the audit log", async () => {
    await signIn("technician");
    const created = await createTicket(
      req("/tickets", { method: "POST", body: { title: "Docking station not charging laptop", description: "Laptop battery drains while docked at desk 4B.", requesterName: "Maria Lopez", requesterEmail: "maria.lopez@northwind.example", category: "hardware", priority: "medium" } }),
      noParams,
    );
    expect(created.status).toBe(201);
    const ticket = await body(created);
    const read = await getTicket(req(`/tickets/${ticket.id}`), withParams({ id: ticket.id }));
    expect((await body(read)).ticket.title).toContain("Docking station");

    const patched = await patchTicket(req(`/tickets/${ticket.id}`, { method: "PATCH", body: { status: "in_progress" } }), withParams({ id: ticket.id }));
    expect(patched.status).toBe(200);
    expect((await body(patched)).status).toBe("in_progress");

    const audit = await getMemoryStore().auditLog.list({ where: { entityId: ticket.id } });
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["ticket.create", "ticket.update"]));
  });

  it("returns 404 for unknown and malformed ids", async () => {
    await signIn("viewer");
    expect((await getTicket(req("/tickets/00000000-0000-4000-8000-00000000ffff"), withParams({ id: "00000000-0000-4000-8000-00000000ffff" }))).status).toBe(404);
    expect([400, 404]).toContain((await getTicket(req("/tickets/not-a-uuid"), withParams({ id: "not-a-uuid" }))).status);
  });

  it("AI classify works in demo mode and reports the provider", async () => {
    await signIn("technician");
    const ticket = (await getMemoryStore().tickets.list({ limit: 1 }))[0];
    const res = await ticketAi(req(`/tickets/${ticket.id}/ai`, { method: "POST", body: { task: "classify" } }), withParams({ id: ticket.id }));
    expect(res.status).toBe(200);
    const data = await body(res);
    expect(data.provider).toBe("demo");
    expect(data.result.category).toBeTruthy();
  });
});

describe("automation API", () => {
  async function onboardingId() {
    return (await getMemoryStore().workflows.list({ where: { key: "employee-onboarding" } }))[0].id;
  }
  const input = { fullName: "Morgan Ellis", email: "morgan.ellis@northwind.example", department: "Finance", jobTitle: "Financial Analyst", managerEmail: "grace.liu@northwind.example", startDate: "2027-01-04" };

  it("dry runs change nothing", async () => {
    await signIn("technician");
    const id = await onboardingId();
    const before = (await getMemoryStore().tickets.list({})).length;
    const res = await requestRun(req(`/workflows/${id}/runs`, { method: "POST", body: { dryRun: true, input } }), withParams({ id }));
    expect(res.ok).toBe(true);
    expect((await body(res)).run.dryRun).toBe(true);
    expect((await getMemoryStore().tickets.list({})).length).toBe(before);
  });

  it("requires a different admin to approve", async () => {
    await signIn("technician");
    const id = await onboardingId();
    const { run } = await body(await requestRun(req(`/workflows/${id}/runs`, { method: "POST", body: { dryRun: false, input } }), withParams({ id })));
    expect(run.status).toBe("pending_approval");

    expect((await approveRun(req(`/runs/${run.id}/approve`, { method: "POST" }), withParams({ id: run.id }))).status).toBe(403);
    await signIn("admin");
    const approved = await approveRun(req(`/runs/${run.id}/approve`, { method: "POST" }), withParams({ id: run.id }));
    expect(approved.status).toBe(200);
    expect((await body(approved)).run.status).toBe("succeeded");
  });

  it("cron tick requires the secret or an admin", async () => {
    process.env.CRON_SECRET = "test-cron-secret-0123456789";
    try {
      expect((await cronTick(req("/cron/tick", { method: "POST", headers: { authorization: "Bearer wrong" } }), noParams)).status).toBe(401);
      expect((await cronTick(req("/cron/tick", { method: "POST", headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }), noParams)).status).toBe(200);
    } finally {
      delete process.env.CRON_SECRET;
    }
  });
});

describe("assets, diagnostics and assistant", () => {
  it("exports assets as CSV with formula injection neutralised", async () => {
    await signIn("viewer");
    const res = await exportAssets(req("/assets/export"), noParams);
    expect(res.headers.get("content-type")).toContain("text/csv");
    const text = await res.text();
    expect(text.split("\n")[0]).toContain("serialNumber");
    expect(text).not.toMatch(/(^|,)[=+@-][A-Za-z(]/m);
  });

  it("imports a consented diagnostic report and rejects one without consent", async () => {
    await signIn("technician");
    const fresh = { ...sample, collectedAt: new Date().toISOString(), consent: { ...sample.consent, grantedAt: new Date(Date.now() - 1000).toISOString() } };
    const ok = await importDiagnostic(req("/diagnostics/import", { method: "POST", body: fresh }), noParams);
    expect(ok.status).toBe(201);
    expect((await body(ok)).report.findings.length).toBeGreaterThan(0);

    const stale = await importDiagnostic(req("/diagnostics/import", { method: "POST", body: { ...fresh, collectedAt: "2020-01-01T00:00:00Z", consent: { ...fresh.consent, grantedAt: "2020-01-01T00:00:00Z" } } }), noParams);
    expect(stale.status).toBe(400);
    expect((await body(stale)).error.issues[0].path).toBe("collectedAt");

    const refused = await importDiagnostic(req("/diagnostics/import", { method: "POST", body: { ...fresh, consent: { ...fresh.consent, granted: false } } }), noParams);
    expect(refused.status).toBe(400);
  });

  it("assistant answers with citations and never suggests unknown workflows", async () => {
    await signIn("technician");
    const res = await assistant(req("/assistant", { method: "POST", body: { message: "VPN connects but I can't reach the file shares" } }), noParams);
    expect(res.status).toBe(200);
    const data = await body(res);
    expect(data.citations.length).toBeGreaterThan(0);
    expect(typeof data.uncertainty).toBe("string");
    const keys = (await getMemoryStore().workflows.list({})).map((w) => w.key);
    for (const s of data.suggestedWorkflows) expect(keys).toContain(s.key);
  });

  it("assistant rejects oversized prompts", async () => {
    await signIn("technician");
    const res = await assistant(req("/assistant", { method: "POST", body: { message: "a".repeat(20_000) } }), noParams);
    expect(res.status).toBe(400);
  });
});
