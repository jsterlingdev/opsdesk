import { describe, expect, it } from "vitest";
import type { Workflow } from "@/lib/types";
import { approveRun, isScheduleDue, rejectRun, requestRun, retryRun, runScheduler, validateWorkflowInput } from "@/server/automation/engine";
import { createTicket } from "@/server/services/tickets";
import { ctxFor, FIXED_NOW, seededStore } from "../support/fixtures";

async function wf(store: ReturnType<typeof seededStore>, key: string): Promise<Workflow> {
  return (await store.workflows.findOne({ key }))!;
}

const onboardingInput = {
  fullName: "Jordan Rivera",
  email: "jordan.rivera@northwind.example",
  department: "Finance",
  jobTitle: "Financial Analyst",
  managerEmail: "grace.liu@northwind.example",
  startDate: "2026-12-22",
};

describe("workflow input validation", () => {
  it("validates types, select options and rejects unknown keys", async () => {
    const store = seededStore();
    const w = await wf(store, "employee-onboarding");
    expect(validateWorkflowInput(w, onboardingInput)).toEqual(onboardingInput);
    expect(() => validateWorkflowInput(w, { ...onboardingInput, email: "nope" })).toThrow();
    expect(() => validateWorkflowInput(w, { ...onboardingInput, department: "Pirates" })).toThrow();
    expect(() => validateWorkflowInput(w, { ...onboardingInput, extra: "x" })).toThrow();
    const { startDate: _omit, ...missing } = onboardingInput;
    void _omit;
    expect(() => validateWorkflowInput(w, missing)).toThrow();
  });
});

describe("dry runs", () => {
  it("previews every step without side effects", async () => {
    const store = seededStore();
    const ctx = await ctxFor(store, "technician");
    const w = await wf(store, "employee-onboarding");
    const ticketsBefore = await store.tickets.count();
    const { preview, run } = await requestRun(ctx, w, { dryRun: true, input: onboardingInput, trigger: "manual" });
    expect(run.dryRun).toBe(true);
    expect(run.status).toBe("succeeded");
    expect(preview!.steps).toHaveLength(w.steps.length);
    expect(preview!.steps.every((s) => s.willRun && !s.problem)).toBe(true);
    expect(preview!.steps.find((s) => s.action === "directory.create_user")!.kind).toBe("simulated");
    expect(preview!.steps[0]!.description).toContain("jordan.rivera@northwind.example");
    expect(await store.tickets.count()).toBe(ticketsBefore);
    const logs = await store.workflowRunLogs.list({ where: { runId: run.id } });
    expect(logs.every((l) => l.message.startsWith("[DRY RUN]"))).toBe(true);
  });

  it("previews event workflows with labeled sample data", async () => {
    const store = seededStore();
    const ctx = await ctxFor(store, "technician");
    const { preview } = await requestRun(ctx, await wf(store, "account-lockout-resolution"), { dryRun: true, trigger: "manual" });
    expect(preview!.run.context.sample).toBe(true);
    expect(preview!.conditionsMet).toBe(true);
  });

  it("refuses a real manual run of an event-triggered workflow", async () => {
    const store = seededStore();
    const ctx = await ctxFor(store, "technician");
    await expect(requestRun(ctx, await wf(store, "low-disk-space"), { dryRun: false, trigger: "manual" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("approvals", () => {
  it("holds approval-gated runs, blocks self-approval, then executes on a second admin's approval", async () => {
    const store = seededStore();
    const tech = await ctxFor(store, "technician");
    const admin = await ctxFor(store, "admin");
    const w = await wf(store, "employee-onboarding");

    const { run } = await requestRun(tech, w, { dryRun: false, input: onboardingInput, trigger: "manual" });
    expect(run.status).toBe("pending_approval");
    expect(await store.notifications.count({ where: { kind: "approval" } })).toBeGreaterThan(1);

    await expect(approveRun(tech, run.id)).rejects.toMatchObject({ status: 403 });

    const done = await approveRun(admin, run.id);
    expect(done.status).toBe("succeeded");
    expect(done.approvedBy).toBe(admin.actor.id);

    const logs = await store.workflowRunLogs.list({ where: { runId: run.id }, orderBy: [{ field: "createdAt", dir: "asc" }] });
    const createUser = logs.find((l) => l.stepKey === "create_account")!;
    expect(createUser.simulated).toBe(true);
    expect(createUser.message).toContain("[SIMULATED");
    const ticketLog = logs.find((l) => l.stepKey === "equipment_ticket")!;
    expect(ticketLog.simulated).toBe(false);
    expect(await store.tickets.findOne({ title: "Prepare equipment for Jordan Rivera (starts 2026-12-22)" })).not.toBeNull();

    await expect(approveRun(admin, run.id)).rejects.toMatchObject({ status: 409 });
  });

  it("blocks an admin from approving their own request", async () => {
    const store = seededStore();
    const admin = await ctxFor(store, "admin");
    const { run } = await requestRun(admin, await wf(store, "employee-offboarding"), {
      dryRun: false,
      trigger: "manual",
      input: { fullName: "Chris Doyle", email: "chris.doyle@northwind.example", managerEmail: "david.kim@northwind.example", lastDay: "2026-12-19" },
    });
    await expect(approveRun(admin, run.id)).rejects.toMatchObject({ status: 403 });
  });

  it("records rejection with a reason", async () => {
    const store = seededStore();
    const tech = await ctxFor(store, "technician");
    const admin = await ctxFor(store, "admin");
    const { run } = await requestRun(tech, await wf(store, "employee-onboarding"), { dryRun: false, input: onboardingInput, trigger: "manual" });
    const rejected = await rejectRun(admin, run.id, "Start date not confirmed by HR");
    expect(rejected.status).toBe("rejected");
    expect(rejected.rejectionReason).toBe("Start date not confirmed by HR");
  });
});

describe("retries and failures", () => {
  it("retries transient errors and succeeds", async () => {
    const store = seededStore();
    const tech = await ctxFor(store, "technician");
    const admin = await ctxFor(store, "admin");
    const { run } = await requestRun(tech, await wf(store, "employee-onboarding"), { dryRun: false, input: { ...onboardingInput, email: "jordan+flaky@northwind.example" }, trigger: "manual" });
    const done = await approveRun(admin, run.id);
    expect(done.status).toBe("succeeded");
    const logs = await store.workflowRunLogs.list({ where: { runId: run.id, stepKey: "create_account" } });
    expect(logs.map((l) => l.level)).toEqual(["warn", "info"]);
  });

  it("fails permanently on non-retryable errors, notifies, and supports a retry run", async () => {
    const store = seededStore();
    const tech = await ctxFor(store, "technician");
    const admin = await ctxFor(store, "admin");
    const { run } = await requestRun(tech, await wf(store, "employee-onboarding"), { dryRun: false, input: { ...onboardingInput, email: "jordan+nolicense@northwind.example" }, trigger: "manual" });
    const failed = await approveRun(admin, run.id);
    expect(failed.status).toBe("failed");
    expect(failed.error).toContain("No available");
    expect((failed.output.stepStatus as Record<string, string>).assign_license).toBe("failed");
    expect((failed.output.stepStatus as Record<string, string>).equipment_ticket).toBeUndefined();
    expect(await store.notifications.findOne({ kind: "run_failed", userId: tech.actor.id })).not.toBeNull();

    const retry = await retryRun(tech, run.id);
    expect(retry.retryOf).toBe(run.id);
    expect(retry.attempt).toBe(2);
    expect(retry.status).toBe("pending_approval");
    await expect(retryRun(tech, retry.id)).rejects.toMatchObject({ status: 409 });
  });
});

describe("event-triggered workflows", () => {
  it("runs the software workflow on matching tickets and resolves catalog requests", async () => {
    const store = seededStore();
    const tech = await ctxFor(store, "technician");
    const t = await createTicket(tech, { title: "Please install Notepad++", description: "I need Notepad++ installed to edit config files.", requesterName: "Tom Becker", requesterEmail: "tom.becker@northwind.example", category: "software", priority: "low" });
    const run = await store.workflowRuns.findOne({ workflowKey: "software-installation-request" });
    expect(run?.status).toBe("succeeded");
    const after = (await store.tickets.get(t.id))!;
    expect(after.status).toBe("resolved");
    expect(after.resolutionNotes).toContain("Notepad++");
  });

  it("routes non-catalog software to review via continueOnError", async () => {
    const store = seededStore();
    const tech = await ctxFor(store, "technician");
    const t = await createTicket(tech, { title: "Install BitTorrent please", description: "Need a torrent client installed for large files.", requesterName: "Tom Becker", requesterEmail: "tom.becker@northwind.example", category: "software", priority: "low" });
    const run = (await store.workflowRuns.findOne({ workflowKey: "software-installation-request" }))!;
    expect(run.status).toBe("succeeded");
    const comments = await store.ticketComments.list({ where: { ticketId: t.id } });
    expect(comments.some((c) => c.internal && c.body.includes("security review"))).toBe(true);
    expect((await store.tickets.get(t.id))!.status).toBe("new");
  });

  it("queues an approval for lockout tickets and does not chain events from automation-created tickets", async () => {
    const store = seededStore();
    const tech = await ctxFor(store, "technician");
    await createTicket(tech, { title: "Locked out of my account", description: "My account is locked out after the weekend.", requesterName: "Tom Becker", requesterEmail: "tom.becker@northwind.example", category: "account_access", priority: "high" });
    const run = (await store.workflowRuns.findOne({ workflowKey: "account-lockout-resolution", status: "pending_approval" }))!;
    expect(run.requestedBy).toBeNull();
    expect(await store.workflowRuns.count({ where: { workflowKey: "password-reset-request", createdAt: { gte: FIXED_NOW.toISOString() } } })).toBe(0);
  });
});

describe("scheduler", () => {
  it("computes interval and weekly due times", async () => {
    const store = seededStore();
    const hourly = await wf(store, "sla-escalation");
    expect(isScheduleDue({ ...hourly, lastScheduledAt: null }, FIXED_NOW)).toBe(true);
    expect(isScheduleDue({ ...hourly, lastScheduledAt: new Date(FIXED_NOW.getTime() - 30 * 60_000).toISOString() }, FIXED_NOW)).toBe(false);
    expect(isScheduleDue({ ...hourly, enabled: false, lastScheduledAt: null }, FIXED_NOW)).toBe(false);

    const weekly = await wf(store, "weekly-it-report"); // Monday 08:00 UTC; FIXED_NOW is Tuesday
    expect(isScheduleDue({ ...weekly, lastScheduledAt: "2026-12-14T08:05:00.000Z" }, FIXED_NOW)).toBe(false);
    expect(isScheduleDue({ ...weekly, lastScheduledAt: "2026-12-07T08:05:00.000Z" }, FIXED_NOW)).toBe(true);
  });

  it("runs due workflows, escalates breached tickets once per day", async () => {
    const store = seededStore();
    const admin = await ctxFor(store, "admin");
    for (const w of await store.workflows.list()) await store.workflows.update(w.id, { lastScheduledAt: null });
    const { started } = await runScheduler(admin);
    expect(started.map((s) => s.workflow).sort()).toEqual(["sla-escalation", "weekly-it-report"]);
    expect(started.every((s) => s.status === "succeeded")).toBe(true);

    const report = (await store.workflowRuns.findOne({ workflowKey: "weekly-it-report", createdAt: { gte: FIXED_NOW.toISOString() } }))!;
    expect(typeof report.output.headline).toBe("string");

    const escalationsBefore = await store.ticketEvents.count({ where: { type: "escalated" } });
    for (const w of await store.workflows.list()) await store.workflows.update(w.id, { lastScheduledAt: null });
    await runScheduler(admin);
    expect(await store.ticketEvents.count({ where: { type: "escalated" } })).toBe(escalationsBefore);
  });
});
