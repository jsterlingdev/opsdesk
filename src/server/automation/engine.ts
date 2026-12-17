import "server-only";
import { z } from "zod";
import type { AutomationEvent, LogLevel, Workflow, WorkflowRun } from "@/lib/types";
import { canApproveRun } from "@/server/auth/permissions";
import { nowOf, type Actor, type ServiceContext } from "@/server/context";
import { conflict, forbidden, HttpError, notFound } from "@/server/http/errors";
import { audit } from "@/server/services/audit";
import { notify } from "@/server/services/notifications";
import { ACTIONS, ActionError } from "./actions";
import { evaluateCondition } from "./conditions";
import { renderParams } from "./template";

export const engineConfig = {
  /** Base delay for exponential backoff between step retries (capped at 2 s; requests stay short). */
  backoffBaseMs: 250,
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface StepPreview {
  key: string;
  name: string;
  action: string;
  kind: "internal" | "simulated" | "unknown";
  system: string;
  params: Record<string, unknown>;
  description: string;
  willRun: boolean;
  conditional: boolean;
  problem: string | null;
}

export interface DryRunResult {
  run: WorkflowRun;
  conditionsMet: boolean;
  requiresApproval: boolean;
  steps: StepPreview[];
}

type StepState = { status: "succeeded" | "failed" | "skipped"; output?: Record<string, unknown>; error?: string };

// --------------------------------------------------------------------------- input validation

export function validateWorkflowInput(wf: Workflow, input: Record<string, string>): Record<string, string> {
  const shape: Record<string, z.ZodType> = {};
  for (const f of wf.inputFields) {
    let s: z.ZodType;
    if (f.type === "email") s = z.email(`${f.label} must be a valid email.`).max(200);
    else if (f.type === "date") s = z.iso.date(`${f.label} must be a date (YYYY-MM-DD).`);
    else if (f.type === "select") s = z.enum(f.options as [string, ...string[]], `${f.label} must be one of: ${f.options?.join(", ")}.`);
    else s = z.string().trim().min(1, `${f.label} is required.`).max(200);
    shape[f.key] = f.required ? s : s.optional();
  }
  // Strict: unknown keys are rejected rather than silently passed into templates.
  return z.object(shape).strict().parse(input) as Record<string, string>;
}

// --------------------------------------------------------------------------- context

function buildContext(wf: Workflow, base: Record<string, unknown>, now: Date): Record<string, unknown> {
  const ctx: Record<string, unknown> = { ...base, workflow: { key: wf.key, name: wf.name }, now: now.toISOString(), steps: {} };
  const ticket = base.ticket as { title?: string; description?: string } | undefined;
  if (ticket) ctx.ticket = { ...ticket, text: `${ticket.title ?? ""}\n${ticket.description ?? ""}` };
  return ctx;
}

async function log(ctx: ServiceContext, run: WorkflowRun, stepIndex: number, stepKey: string, level: LogLevel, message: string, simulated: boolean, data: Record<string, unknown> = {}) {
  await ctx.store.workflowRunLogs.insert({ runId: run.id, stepIndex, stepKey, level, message, simulated, data, createdAt: nowOf(ctx).toISOString() });
}

// --------------------------------------------------------------------------- dry run

const SAMPLE_ID = "00000000-0000-4000-8000-00000000a11e";

/** Representative event data for previewing event-triggered workflows. Clearly marked as sample data. */
export function sampleEventPayload(event: AutomationEvent): Record<string, unknown> {
  if (event === "ticket.created" || event === "ticket.updated") {
    return {
      sample: true,
      ticket: {
        id: SAMPLE_ID,
        number: 9999,
        title: "Sample: locked out of my account, need password reset — please install Notepad++",
        description: "Sample ticket used for dry-run previews. It mentions several triggers so each workflow's conditions can be shown.",
        category: "account_access",
        priority: "high",
        requesterName: "Sample User",
        requesterEmail: "sample.user@northwind.example",
        assetId: null,
      },
    };
  }
  return {
    sample: true,
    asset: { id: SAMPLE_ID, name: "NW-LT-SAMPLE", ownerEmail: "sample.user@northwind.example" },
    report: {
      id: SAMPLE_ID,
      healthScore: 48,
      collectedAt: new Date(0).toISOString(),
      systemDriveFreePercent: 7,
      systemDriveFreeGb: 17.5,
      findings: [],
      findingSummary: "Sample: system drive 7% free; memory usage 92%.",
    },
  };
}

export function previewSteps(wf: Workflow, context: Record<string, unknown>): StepPreview[] {
  // Assume every earlier step succeeds so conditional steps show their happy-path behaviour.
  const assumed: Record<string, StepState> = {};
  return wf.steps.map((step) => {
    const action = ACTIONS[step.action];
    const c = { ...context, steps: assumed };
    const willRun = evaluateCondition(step.when, c);
    const params = renderParams(step.params, c);
    let problem: string | null = null;
    let description = "";
    if (!action) problem = `Unknown action "${step.action}".`;
    else {
      const parsed = action.params.safeParse(params);
      if (!parsed.success) problem = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      else description = action.preview(parsed.data);
    }
    assumed[step.key] = { status: willRun ? "succeeded" : "skipped", output: {} };
    return {
      key: step.key,
      name: step.name,
      action: step.action,
      kind: action?.kind ?? "unknown",
      system: action?.system ?? "—",
      params,
      description,
      willRun,
      conditional: Boolean(step.when),
      problem,
    };
  });
}

// --------------------------------------------------------------------------- requesting runs

export interface RunRequest {
  dryRun: boolean;
  input?: Record<string, string>;
  trigger: "manual" | "event" | "schedule";
  payload?: Record<string, unknown>;
}

export async function requestRun(ctx: ServiceContext, wf: Workflow, req: RunRequest): Promise<{ run: WorkflowRun; preview?: DryRunResult }> {
  if (!wf.enabled && req.trigger !== "manual") throw conflict("Workflow is disabled.");
  if (!wf.enabled && !req.dryRun) throw conflict("Workflow is disabled. Enable it before running.");
  if (req.trigger === "manual" && wf.trigger.type === "event" && !req.dryRun) {
    throw new HttpError(400, "validation_error", "This workflow runs when its event occurs. Use a dry run to preview it with sample data.");
  }
  const now = nowOf(ctx);
  const input = req.trigger === "manual" ? validateWorkflowInput(wf, req.input ?? {}) : {};
  const payload = req.payload ?? (req.dryRun && wf.trigger.type === "event" ? sampleEventPayload(wf.trigger.event) : {});
  const context = buildContext(wf, { input, ...payload }, now);
  const conditionsMet = evaluateCondition(wf.conditions, context);
  // Only manual runs have a human requester. Event/schedule runs are requested by "Automation", so whoever
  // caused the event (e.g. an admin who opened the ticket) can still be the approver.
  const isUser = ctx.actor.role !== "system" && req.trigger === "manual";

  const base = {
    workflowId: wf.id,
    workflowKey: wf.key,
    workflowName: wf.name,
    dryRun: req.dryRun,
    triggerType: req.trigger,
    context,
    output: {},
    attempt: 1,
    retryOf: null,
    requestedBy: isUser ? ctx.actor.id : null,
    requestedByName: isUser ? ctx.actor.name : "Automation",
    approvedBy: null,
    approvedAt: null,
    rejectionReason: null,
    error: null,
    createdAt: now.toISOString(),
  };

  if (req.dryRun) {
    const steps = previewSteps(wf, context);
    const problems = steps.filter((s) => s.problem);
    const run = await ctx.store.workflowRuns.insert({
      ...base,
      status: problems.length ? "failed" : "succeeded",
      error: problems.length ? `Dry run found ${problems.length} problem(s).` : null,
      output: { dryRun: true, conditionsMet, steps: steps.map((s) => ({ key: s.key, willRun: s.willRun, problem: s.problem })) },
      startedAt: now.toISOString(),
      finishedAt: now.toISOString(),
    });
    for (const [i, s] of steps.entries()) {
      await log(ctx, run, i, s.key, s.problem ? "error" : "info", `[DRY RUN] ${s.willRun ? s.description || s.name : `Skipped: condition not met (${s.name})`}${s.problem ? ` — ${s.problem}` : ""}`, s.kind === "simulated");
    }
    await audit(ctx, "workflow.dry_run", "workflow_run", run.id, { workflow: wf.key });
    return { run, preview: { run, conditionsMet, requiresApproval: wf.requiresApproval, steps } };
  }

  if (!conditionsMet) throw conflict("Workflow conditions are not met for this input.");

  const run = await ctx.store.workflowRuns.insert({
    ...base,
    status: wf.requiresApproval ? "pending_approval" : "running",
    startedAt: wf.requiresApproval ? null : now.toISOString(),
    finishedAt: null,
  });
  await audit(ctx, "workflow.request", "workflow_run", run.id, { workflow: wf.key, trigger: req.trigger });

  if (wf.requiresApproval) {
    await log(ctx, run, -1, "approval", "info", `Awaiting approval from an admin${isUser ? ` other than ${ctx.actor.name}` : ""}.`, false);
    await notify(ctx, "admins", {
      kind: "approval",
      title: `Approval needed: ${wf.name}`,
      body: `${run.requestedByName} requested a run${req.trigger === "event" ? " (triggered automatically)" : ""}.`,
      link: `/automation/runs/${run.id}`,
    });
    return { run };
  }
  return { run: await executeRun(ctx, run, wf) };
}

// --------------------------------------------------------------------------- execution

export async function executeRun(ctx: ServiceContext, run: WorkflowRun, wf: Workflow): Promise<WorkflowRun> {
  const startedAt = nowOf(ctx).toISOString();
  run = await ctx.store.workflowRuns.update(run.id, { status: "running", startedAt });
  const automationActor: Actor = { id: null, email: "automation@opsdesk", name: `Automation · ${wf.name}`, role: "system" };
  const svc: ServiceContext = { ...ctx, actor: automationActor, eventDepth: (ctx.eventDepth ?? 0) + 1 };

  const steps: Record<string, StepState> = {};
  const context = { ...run.context, steps };
  let failure: string | null = null;

  for (const [i, step] of wf.steps.entries()) {
    const action = ACTIONS[step.action];
    if (!evaluateCondition(step.when, context)) {
      steps[step.key] = { status: "skipped" };
      await log(ctx, run, i, step.key, "debug", `Skipped "${step.name}": condition not met.`, false);
      continue;
    }
    if (!action) {
      failure = `Unknown action "${step.action}" in step "${step.name}".`;
      steps[step.key] = { status: "failed", error: failure };
      await log(ctx, run, i, step.key, "error", failure, false);
      break;
    }
    const parsed = action.params.safeParse(renderParams(step.params, context));
    if (!parsed.success) {
      const msg = `Invalid parameters for "${step.name}": ${parsed.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ")}`;
      steps[step.key] = { status: "failed", error: msg };
      await log(ctx, run, i, step.key, "error", msg, action.kind === "simulated");
      if (step.continueOnError) continue;
      failure = msg;
      break;
    }

    const maxAttempts = 1 + Math.max(0, Math.min(step.retries ?? 0, 5));
    let lastError: ActionError | Error | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await action.execute(parsed.data, { svc, run, attempt });
        steps[step.key] = { status: "succeeded", output: res.output ?? {} };
        await log(ctx, run, i, step.key, "info", `${action.kind === "simulated" ? `[SIMULATED · ${action.system}] ` : ""}${res.message}`, action.kind === "simulated", {
          attempt,
          ...(res.output ? { output: res.output } : {}),
        });
        lastError = null;
        break;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        const retryable = err instanceof ActionError ? err.retryable : false;
        const willRetry = retryable && attempt < maxAttempts;
        await log(ctx, run, i, step.key, willRetry ? "warn" : "error", `${step.name} failed (attempt ${attempt}/${maxAttempts}): ${lastError.message}${willRetry ? " — retrying" : ""}`, action.kind === "simulated", { attempt });
        if (!willRetry) break;
        await sleep(Math.min(2000, engineConfig.backoffBaseMs * 2 ** (attempt - 1)));
      }
    }
    if (lastError) {
      steps[step.key] = { status: "failed", error: lastError.message };
      if (step.continueOnError) continue;
      failure = `${step.name}: ${lastError.message}`;
      break;
    }
  }

  const finishedAt = nowOf(ctx).toISOString();
  const lastOutput = Object.values(steps).reverse().find((s) => s.status === "succeeded" && s.output && Object.keys(s.output).length)?.output ?? {};
  run = await ctx.store.workflowRuns.update(run.id, {
    status: failure ? "failed" : "succeeded",
    error: failure,
    finishedAt,
    context: { ...run.context, steps },
    output: { ...lastOutput, stepStatus: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, v.status])) },
  });
  await audit(ctx, failure ? "workflow.failed" : "workflow.run", "workflow_run", run.id, { workflow: wf.key, error: failure });

  if (failure) {
    await notify(ctx, "admins", { kind: "run_failed", title: `Workflow failed: ${wf.name}`, body: failure, link: `/automation/runs/${run.id}` });
    if (run.requestedBy) {
      const requester = await ctx.store.profiles.get(run.requestedBy);
      if (requester && requester.role !== "admin") {
        await notify(ctx, { userId: run.requestedBy }, { kind: "run_failed", title: `Your run of ${wf.name} failed`, body: failure, link: `/automation/runs/${run.id}` });
      }
    }
  }
  return run;
}

// --------------------------------------------------------------------------- approvals

async function loadRun(ctx: ServiceContext, runId: string) {
  const run = await ctx.store.workflowRuns.get(runId);
  if (!run) throw notFound("Run");
  const wf = await ctx.store.workflows.get(run.workflowId);
  if (!wf) throw notFound("Workflow");
  return { run, wf };
}

export async function approveRun(ctx: ServiceContext, runId: string): Promise<WorkflowRun> {
  const { run, wf } = await loadRun(ctx, runId);
  if (ctx.actor.role === "system" || !ctx.actor.id) throw forbidden();
  const check = canApproveRun({ id: ctx.actor.id, role: ctx.actor.role }, run);
  if (!check.ok) throw run.status !== "pending_approval" ? conflict(check.reason) : forbidden(check.reason);
  const now = nowOf(ctx).toISOString();
  const approved = await ctx.store.workflowRuns.update(run.id, { approvedBy: ctx.actor.id, approvedAt: now });
  await log(ctx, approved, -1, "approval", "info", `Approved by ${ctx.actor.name}.`, false);
  await audit(ctx, "workflow.approve", "workflow_run", run.id, { workflow: wf.key });
  return executeRun(ctx, approved, wf);
}

export async function rejectRun(ctx: ServiceContext, runId: string, reason: string): Promise<WorkflowRun> {
  const { run, wf } = await loadRun(ctx, runId);
  if (run.status !== "pending_approval") throw conflict("Run is not awaiting approval.");
  const now = nowOf(ctx).toISOString();
  const rejected = await ctx.store.workflowRuns.update(run.id, { status: "rejected", rejectionReason: reason, finishedAt: now });
  await log(ctx, rejected, -1, "approval", "warn", `Rejected by ${ctx.actor.name}: ${reason}`, false);
  await audit(ctx, "workflow.reject", "workflow_run", run.id, { workflow: wf.key, reason });
  if (run.requestedBy) await notify(ctx, { userId: run.requestedBy }, { kind: "run_rejected", title: `Run rejected: ${wf.name}`, body: reason, link: `/automation/runs/${run.id}` });
  return rejected;
}

/** Re-runs a failed run with the same input as a new attempt. Approval-gated workflows need approval again. */
export async function retryRun(ctx: ServiceContext, runId: string): Promise<WorkflowRun> {
  const { run, wf } = await loadRun(ctx, runId);
  if (run.status !== "failed" || run.dryRun) throw conflict("Only failed, non-dry-run runs can be retried.");
  if (!wf.enabled) throw conflict("Workflow is disabled.");
  const now = nowOf(ctx).toISOString();
  const { steps: _previous, ...context } = run.context as Record<string, unknown>;
  void _previous;
  const isUser = ctx.actor.role !== "system";
  const retry = await ctx.store.workflowRuns.insert({
    workflowId: wf.id,
    workflowKey: wf.key,
    workflowName: wf.name,
    status: wf.requiresApproval ? "pending_approval" : "running",
    dryRun: false,
    triggerType: run.triggerType,
    context: { ...context, steps: {} },
    output: {},
    attempt: run.attempt + 1,
    retryOf: run.id,
    requestedBy: isUser ? ctx.actor.id : null,
    requestedByName: isUser ? ctx.actor.name : "Automation",
    approvedBy: null,
    approvedAt: null,
    rejectionReason: null,
    error: null,
    startedAt: wf.requiresApproval ? null : now,
    finishedAt: null,
    createdAt: now,
  });
  await audit(ctx, "workflow.retry", "workflow_run", retry.id, { workflow: wf.key, retryOf: run.id });
  if (wf.requiresApproval) {
    await log(ctx, retry, -1, "approval", "info", `Retry of attempt ${run.attempt}; awaiting approval.`, false);
    await notify(ctx, "admins", { kind: "approval", title: `Approval needed: ${wf.name} (retry)`, body: `${retry.requestedByName} requested a retry.`, link: `/automation/runs/${retry.id}` });
    return retry;
  }
  return executeRun(ctx, retry, wf);
}

// --------------------------------------------------------------------------- events and schedules

export async function dispatchEvent(ctx: ServiceContext, event: AutomationEvent, payload: Record<string, unknown>): Promise<WorkflowRun[]> {
  const workflows = await ctx.store.workflows.list({ where: { enabled: true } });
  const matching = workflows.filter((w) => w.trigger.type === "event" && w.trigger.event === event);
  const runs: WorkflowRun[] = [];
  for (const wf of matching) {
    const context = buildContext(wf, payload, nowOf(ctx));
    if (!evaluateCondition(wf.conditions, context)) continue;
    try {
      const { run } = await requestRun({ ...ctx, actor: { ...ctx.actor } }, wf, { dryRun: false, trigger: "event", payload });
      runs.push(run);
    } catch (err) {
      console.error(`[opsdesk] workflow ${wf.key} failed to start for ${event}`, err);
    }
  }
  return runs;
}

export function isScheduleDue(wf: Workflow, now: Date): boolean {
  if (wf.trigger.type !== "schedule" || !wf.enabled) return false;
  const last = wf.lastScheduledAt ? new Date(wf.lastScheduledAt) : null;
  const s = wf.trigger.schedule;
  if (s.kind === "interval") return !last || now.getTime() - last.getTime() >= s.minutes * 60_000 - 1000;
  const slot = new Date(now);
  slot.setUTCHours(s.hour, 0, 0, 0);
  slot.setUTCDate(slot.getUTCDate() - ((slot.getUTCDay() - s.dayOfWeek + 7) % 7));
  if (slot > now) slot.setUTCDate(slot.getUTCDate() - 7);
  return !last || last < slot;
}

export async function runScheduler(ctx: ServiceContext): Promise<{ started: { workflow: string; runId: string; status: string }[] }> {
  const now = nowOf(ctx);
  const workflows = await ctx.store.workflows.list({ where: { enabled: true } });
  const started: { workflow: string; runId: string; status: string }[] = [];
  for (const wf of workflows.filter((w) => isScheduleDue(w, now))) {
    await ctx.store.workflows.update(wf.id, { lastScheduledAt: now.toISOString() });
    const { run } = await requestRun(ctx, wf, { dryRun: false, trigger: "schedule" });
    started.push({ workflow: wf.key, runId: run.id, status: run.status });
  }
  return { started };
}

export async function setWorkflowEnabled(ctx: ServiceContext, id: string, enabled: boolean): Promise<Workflow> {
  const wf = await ctx.store.workflows.get(id);
  if (!wf) throw notFound("Workflow");
  const updated = await ctx.store.workflows.update(id, { enabled, updatedAt: nowOf(ctx).toISOString() });
  await audit(ctx, "workflow.toggle", "workflow", id, { workflow: wf.key, enabled });
  return updated;
}
