import "server-only";
import { getPath } from "./conditions";

const TOKEN = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

/**
 * Renders {{path}} placeholders by plain lookup. There is no expression language, so a value
 * that itself contains "{{...}}" or code is inserted as text and never evaluated.
 * A string that is exactly one placeholder keeps the referenced value's type (number, array, null).
 */
export function renderValue(value: unknown, ctx: unknown): unknown {
  if (typeof value === "string") {
    const whole = value.match(/^\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}$/);
    if (whole) {
      const v = getPath(ctx, whole[1]!);
      return v === undefined ? null : v;
    }
    return value.replace(TOKEN, (_, path: string) => {
      const v = getPath(ctx, path);
      if (v === undefined || v === null) return "";
      return typeof v === "object" ? JSON.stringify(v) : String(v);
    });
  }
  if (Array.isArray(value)) return value.map((v) => renderValue(v, ctx));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, renderValue(v, ctx)]));
  }
  return value;
}

export function renderParams(params: Record<string, unknown>, ctx: unknown): Record<string, unknown> {
  return renderValue(params, ctx) as Record<string, unknown>;
}
