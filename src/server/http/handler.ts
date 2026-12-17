import "server-only";
import { NextResponse } from "next/server";
import { ZodError, type z } from "zod";
import { NotFoundError } from "@/server/data/store";
import { HttpError } from "./errors";
import { limiter } from "./rate-limit";

type RouteContext<P> = { params: Promise<P> };

export function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    const headers: Record<string, string> = {};
    if (err.code === "rate_limited" && typeof err.extra?.retryAfter === "number") headers["Retry-After"] = String(err.extra.retryAfter);
    return NextResponse.json({ error: { code: err.code, message: err.message, ...(err.extra ?? {}) } }, { status: err.status, headers });
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "validation_error",
          message: "The request is invalid.",
          issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      },
      { status: 400 },
    );
  }
  if (err instanceof NotFoundError) {
    return NextResponse.json({ error: { code: "not_found", message: err.message } }, { status: 404 });
  }
  console.error("[opsdesk] unhandled route error", err);
  return NextResponse.json({ error: { code: "internal", message: "Something went wrong. The error has been logged." } }, { status: 500 });
}

/** Wraps a route handler with uniform error mapping. */
export function route<P = Record<string, never>>(fn: (req: Request, params: P) => Promise<Response>) {
  return async (req: Request, context: RouteContext<P>): Promise<Response> => {
    try {
      const params = context?.params ? await context.params : ({} as P);
      return await fn(req, params);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export async function parseJson<S extends z.ZodType>(req: Request, schema: S, maxBytes = 256 * 1024): Promise<z.infer<S>> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "payload_too_large", `Request body exceeds ${Math.round(maxBytes / 1024)} KB.`);
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, "validation_error", "Request body is not valid JSON.");
  }
  return schema.parse(body);
}

export function parseQuery<S extends z.ZodType>(req: Request, schema: S): z.infer<S> {
  const url = new URL(req.url);
  const obj: Record<string, string | string[]> = {};
  for (const key of new Set(url.searchParams.keys())) {
    const all = url.searchParams.getAll(key);
    obj[key] = all.length > 1 ? all : all[0]!;
  }
  return schema.parse(obj);
}

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}

export function enforceRateLimit(name: Parameters<typeof limiter>[0], key: string) {
  const r = limiter(name).take(key);
  if (!r.ok) throw new HttpError(429, "rate_limited", "Too many requests. Try again shortly.", { retryAfter: r.retryAfterSeconds });
}
