import "server-only";
import { notFound } from "next/navigation";
import { NotFoundError } from "@/server/data/store";
import { HttpError } from "@/server/http/errors";

/** Flattens Next's searchParams into single string values (first value wins). */
export function flatParams(sp: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) {
    const value = Array.isArray(v) ? v[0] : v;
    if (value !== undefined && value !== "") out[k] = value;
  }
  return out;
}

/** Runs a service lookup and renders the not-found page for missing records. */
export async function orNotFound<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof NotFoundError || (err instanceof HttpError && err.status === 404)) notFound();
    throw err;
  }
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
