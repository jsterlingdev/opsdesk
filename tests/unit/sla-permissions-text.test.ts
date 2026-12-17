import { describe, expect, it } from "vitest";
import { computeSlaDue, slaState } from "@/lib/sla";
import { can, canApproveRun, PERMISSIONS, roleAtLeast } from "@/server/auth/permissions";
import { createSessionToken, verifySessionToken } from "@/server/auth/token";
import { RateLimiter } from "@/server/http/rate-limit";
import { csvCell, parseCsv } from "@/server/services/csv";
import { bm25Rank, cosineSimilarity, tokenize } from "@/server/text/similarity";

describe("SLA", () => {
  const created = "2026-12-15T08:00:00.000Z";

  it("computes resolution targets by priority", () => {
    expect(computeSlaDue(created, "critical")).toBe("2026-12-15T12:00:00.000Z");
    expect(computeSlaDue(created, "low")).toBe("2026-12-18T08:00:00.000Z");
  });

  it("classifies open and resolved tickets", () => {
    const t = { createdAt: created, priority: "high" as const, slaDueAt: computeSlaDue(created, "high"), resolvedAt: null as string | null };
    expect(slaState(t, new Date("2026-12-15T09:00:00Z"))).toBe("on_track");
    expect(slaState(t, new Date("2026-12-15T15:00:00Z"))).toBe("at_risk");
    expect(slaState(t, new Date("2026-12-15T16:30:00Z"))).toBe("breached");
    expect(slaState({ ...t, resolvedAt: "2026-12-15T15:59:00Z" })).toBe("met");
    expect(slaState({ ...t, resolvedAt: "2026-12-15T16:01:00Z" })).toBe("breached");
  });
});

describe("permissions", () => {
  it("orders roles", () => {
    expect(roleAtLeast("admin", "technician")).toBe(true);
    expect(roleAtLeast("viewer", "technician")).toBe(false);
  });

  it("gives viewers read-only access", () => {
    const viewer = { role: "viewer" as const };
    const readPerms = Object.entries(PERMISSIONS).filter(([, r]) => r === "viewer").map(([p]) => p);
    expect(readPerms.every((p) => p.endsWith(".read"))).toBe(true);
    expect(can(viewer, "ticket.read")).toBe(true);
    expect(can(viewer, "ticket.write")).toBe(false);
    expect(can(viewer, "ai.use")).toBe(false);
    expect(can(null, "ticket.read")).toBe(false);
  });

  it("restricts approvals to admins other than the requester", () => {
    const admin = { id: "a", role: "admin" as const };
    expect(canApproveRun(admin, { requestedBy: "t", status: "pending_approval" }).ok).toBe(true);
    expect(canApproveRun(admin, { requestedBy: "a", status: "pending_approval" })).toEqual({ ok: false, reason: "You cannot approve a run you requested." });
    expect(canApproveRun({ id: "t", role: "technician" }, { requestedBy: "x", status: "pending_approval" }).ok).toBe(false);
    expect(canApproveRun(admin, { requestedBy: "t", status: "succeeded" }).ok).toBe(false);
    expect(canApproveRun(admin, { requestedBy: null, status: "pending_approval" }).ok).toBe(true);
  });
});

describe("session tokens", () => {
  const secret = "x".repeat(40);
  it("round-trips and rejects tampering, wrong secret and expiry", () => {
    const now = Date.now();
    const token = createSessionToken("user-1", secret, 60, now);
    expect(verifySessionToken(token, secret, now)?.uid).toBe("user-1");
    expect(verifySessionToken(token, "y".repeat(40), now)).toBeNull();
    const [data, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ uid: "admin", exp: 9e9 })).toString("base64url");
    expect(verifySessionToken(`${forged}.${sig}`, secret, now)).toBeNull();
    expect(verifySessionToken(`${data}.`, secret, now)).toBeNull();
    expect(verifySessionToken(token, secret, now + 61_000)).toBeNull();
    expect(verifySessionToken(undefined, secret)).toBeNull();
  });
});

describe("rate limiter", () => {
  it("allows a burst up to capacity then refills", () => {
    const rl = new RateLimiter(3, 60); // 1 token/second
    const t = 1_000_000;
    expect([rl.take("k", t), rl.take("k", t), rl.take("k", t)].every((r) => r.ok)).toBe(true);
    const blocked = rl.take("k", t);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(1);
    expect(rl.take("k", t + 1000).ok).toBe(true);
    expect(rl.take("other", t).ok).toBe(true);
  });
});

describe("CSV", () => {
  it("parses quoted fields, escaped quotes and CRLF", () => {
    expect(parseCsv('name,notes\r\nNW-1,"a, ""quoted"" note"\r\n\r\nNW-2,plain\n')).toEqual([
      ["name", "notes"],
      ["NW-1", 'a, "quoted" note'],
      ["NW-2", "plain"],
    ]);
  });

  it("neutralizes spreadsheet formulas on export", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-cmd")).toBe("'-cmd");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell(null)).toBe("");
    expect(csvCell(16)).toBe("16");
  });
});

describe("text similarity", () => {
  it("keeps error codes as tokens and drops stopwords", () => {
    expect(tokenize("The update failed with 0x80070002 on my PC")).toEqual(expect.arrayContaining(["update", "fail", "0x80070002", "pc"]));
    expect(tokenize("the and of")).toEqual([]);
  });

  it("scores near-duplicates above unrelated text", () => {
    const a = "VPN disconnects every few minutes when on calls";
    const b = "My VPN keeps disconnecting every few minutes";
    const c = "Printer on second floor is offline";
    expect(cosineSimilarity(a, b)).toBeGreaterThan(0.4);
    expect(cosineSimilarity(a, c)).toBeLessThan(0.1);
  });

  it("ranks documents with BM25 using field weights", () => {
    const docs = [
      { id: "dns", fields: [{ text: "DNS resolution failures", weight: 3 }, { text: "nslookup ipconfig flushdns", weight: 1 }] },
      { id: "printer", fields: [{ text: "Printer offline", weight: 3 }, { text: "spooler queue driver", weight: 1 }] },
    ];
    const ranked = bm25Rank("dns nslookup fails", docs);
    expect(ranked[0]?.id).toBe("dns");
    expect(ranked.find((r) => r.id === "printer")).toBeUndefined();
  });
});
