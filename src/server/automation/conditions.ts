import "server-only";
import type { Condition } from "@/lib/types";

/** Resolves a dot path ("ticket.priority", "steps.install.status") against a plain object. */
export function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    if (typeof cur !== "object") return undefined;
    // Only own properties: never walk into prototypes (e.g. "constructor", "__proto__").
    if (!Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

const MAX_MATCH_INPUT = 5000;

function compareNumbers(a: unknown, b: unknown, fn: (x: number, y: number) => boolean): boolean {
  const x = typeof a === "number" ? a : typeof a === "string" && a.trim() !== "" ? Number(a) : NaN;
  const y = typeof b === "number" ? b : typeof b === "string" && b.trim() !== "" ? Number(b) : NaN;
  if (Number.isNaN(x) || Number.isNaN(y)) {
    // ISO timestamps compare lexically.
    if (typeof a === "string" && typeof b === "string") return fn(a.localeCompare(b), 0);
    return false;
  }
  return fn(x, y);
}

export function evaluateCondition(cond: Condition | null | undefined, ctx: unknown): boolean {
  if (!cond) return true;
  if ("all" in cond) return cond.all.every((c) => evaluateCondition(c, ctx));
  if ("any" in cond) return cond.any.some((c) => evaluateCondition(c, ctx));
  if ("not" in cond) return !evaluateCondition(cond.not, ctx);

  const actual = getPath(ctx, cond.field);
  const expected = cond.value;
  switch (cond.op) {
    case "eq":
      return actual === expected;
    case "neq":
      return actual !== expected;
    case "gt":
      return compareNumbers(actual, expected, (x, y) => x > y);
    case "gte":
      return compareNumbers(actual, expected, (x, y) => x >= y);
    case "lt":
      return compareNumbers(actual, expected, (x, y) => x < y);
    case "lte":
      return compareNumbers(actual, expected, (x, y) => x <= y);
    case "contains":
      if (typeof actual === "string" && typeof expected === "string") return actual.toLowerCase().includes(expected.toLowerCase());
      if (Array.isArray(actual)) return actual.includes(expected);
      return false;
    case "in":
      return Array.isArray(expected) && expected.includes(actual);
    case "exists":
      return (actual !== undefined && actual !== null && actual !== "") === (expected === undefined ? true : Boolean(expected));
    case "matches": {
      if (typeof actual !== "string" || typeof expected !== "string") return false;
      try {
        return new RegExp(expected, "i").test(actual.slice(0, MAX_MATCH_INPUT));
      } catch {
        return false;
      }
    }
    default:
      return false;
  }
}

/** Human-readable rendering for the UI ("ticket.category = account_access AND …"). */
export function describeCondition(cond: Condition | null | undefined): string {
  if (!cond) return "Always";
  if ("all" in cond) return cond.all.map((c) => wrap(c)).join(" AND ");
  if ("any" in cond) return cond.any.map((c) => wrap(c)).join(" OR ");
  if ("not" in cond) return `NOT ${wrap(cond.not)}`;
  const opText: Record<string, string> = { eq: "=", neq: "≠", gt: ">", gte: "≥", lt: "<", lte: "≤", contains: "contains", in: "in", exists: "exists", matches: "matches" };
  const v = cond.op === "exists" ? "" : ` ${Array.isArray(cond.value) ? `[${cond.value.join(", ")}]` : cond.op === "matches" ? `/${String(cond.value)}/` : JSON.stringify(cond.value)}`;
  return `${cond.field} ${opText[cond.op]}${v}`;
}

function wrap(c: Condition): string {
  const s = describeCondition(c);
  return "all" in c || "any" in c ? `(${s})` : s;
}
