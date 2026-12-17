import { describe, expect, it } from "vitest";
import { describeCondition, evaluateCondition, getPath } from "@/server/automation/conditions";
import { renderParams, renderValue } from "@/server/automation/template";

const ctx = {
  ticket: { category: "account_access", priority: "high", text: "I am LOCKED OUT of my account", tags: ["vpn", "mfa"] },
  report: { healthScore: 48, systemDriveFreePercent: "7.5" },
  steps: { install: { status: "failed", output: { package: "Slack" } } },
  empty: "",
};

describe("evaluateCondition", () => {
  it("treats null/undefined as always true", () => {
    expect(evaluateCondition(null, ctx)).toBe(true);
    expect(evaluateCondition(undefined, ctx)).toBe(true);
  });

  it.each([
    [{ field: "ticket.category", op: "eq", value: "account_access" }, true],
    [{ field: "ticket.category", op: "neq", value: "network" }, true],
    [{ field: "report.healthScore", op: "lt", value: 60 }, true],
    [{ field: "report.healthScore", op: "gte", value: 48 }, true],
    [{ field: "report.healthScore", op: "gt", value: 48 }, false],
    [{ field: "report.systemDriveFreePercent", op: "lte", value: 7.5 }, true],
    [{ field: "ticket.text", op: "contains", value: "locked out" }, true],
    [{ field: "ticket.tags", op: "contains", value: "mfa" }, true],
    [{ field: "ticket.priority", op: "in", value: ["high", "critical"] }, true],
    [{ field: "ticket.priority", op: "in", value: "high" }, false],
    [{ field: "ticket.assignee", op: "exists" }, false],
    [{ field: "ticket.assignee", op: "exists", value: false }, true],
    [{ field: "empty", op: "exists" }, false],
    [{ field: "ticket.text", op: "matches", value: "locked out|lockout" }, true],
    [{ field: "ticket.text", op: "matches", value: "([unclosed" }, false],
    [{ field: "steps.install.status", op: "eq", value: "failed" }, true],
  ] as const)("%j → %s", (cond, expected) => {
    expect(evaluateCondition(cond as never, ctx)).toBe(expected);
  });

  it("supports nested all/any/not", () => {
    const cond = {
      all: [
        { field: "ticket.category", op: "eq", value: "account_access" },
        { any: [{ field: "ticket.priority", op: "eq", value: "low" }, { field: "report.healthScore", op: "lt", value: 50 }] },
        { not: { field: "ticket.text", op: "matches", value: "printer" } },
      ],
    } as const;
    expect(evaluateCondition(cond as never, ctx)).toBe(true);
  });

  it("returns false for missing fields on comparisons rather than throwing", () => {
    expect(evaluateCondition({ field: "nope.deep.path", op: "gt", value: 1 }, ctx)).toBe(false);
  });

  it("does not traverse prototype properties", () => {
    expect(getPath(ctx, "ticket.constructor")).toBeUndefined();
    expect(getPath(ctx, "__proto__")).toBeUndefined();
  });

  it("describes conditions for the UI", () => {
    expect(
      describeCondition({ all: [{ field: "a", op: "eq", value: 1 }, { any: [{ field: "b", op: "lt", value: 2 }, { field: "c", op: "exists" }] }] }),
    ).toBe("a = 1 AND (b < 2 OR c exists)");
  });
});

describe("template rendering", () => {
  it("interpolates strings and preserves types for whole-value placeholders", () => {
    expect(renderValue("Score {{report.healthScore}}", ctx)).toBe("Score 48");
    expect(renderValue("{{report.healthScore}}", ctx)).toBe(48);
    expect(renderValue("{{ticket.tags}}", ctx)).toEqual(["vpn", "mfa"]);
    expect(renderValue("{{missing.value}}", ctx)).toBeNull();
  });

  it("renders nested params", () => {
    expect(renderParams({ a: ["x {{ticket.priority}}"], b: { c: "{{steps.install.output.package}}" } }, ctx)).toEqual({ a: ["x high"], b: { c: "Slack" } });
  });

  it("does not evaluate template syntax that appears inside data", () => {
    const hostile = { input: { name: "{{process.env.SECRET}} ${1+1}" } };
    expect(renderValue("Hello {{input.name}}", hostile)).toBe("Hello {{process.env.SECRET}} ${1+1}");
  });
});
