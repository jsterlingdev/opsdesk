export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public issues: { path: string; message: string }[] = [],
  ) {
    super(message);
  }

  fieldError(path: string): string | null {
    return this.issues.find((i) => i.path === path)?.message ?? null;
  }
}

/** Browser-side JSON client for /api/v1. Throws ApiError with the server's message on failure. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; raw?: BodyInit; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: init.method ?? (init.body !== undefined || init.raw !== undefined ? "POST" : "GET"),
    headers: init.raw !== undefined ? { "Content-Type": "text/csv" } : init.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init.raw ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    signal: init.signal,
    cache: "no-store",
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = data?.error ?? {};
    throw new ApiError(res.status, err.code ?? "error", err.message ?? `Request failed (${res.status})`, err.issues ?? []);
  }
  return data as T;
}
