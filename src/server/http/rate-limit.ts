import "server-only";
/**
 * Token-bucket rate limiter. In-memory per server instance, which is adequate for a single
 * container or the demo. For multi-instance production, swap the Map for Redis/Upstash;
 * the interface stays the same.
 */
interface Bucket {
  tokens: number;
  updatedAt: number;
}

export interface RateLimitResult {
  ok: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly capacity: number,
    private readonly refillPerMinute: number,
  ) {}

  take(key: string, now = Date.now()): RateLimitResult {
    const refillPerMs = this.refillPerMinute / 60_000;
    const b = this.buckets.get(key) ?? { tokens: this.capacity, updatedAt: now };
    b.tokens = Math.min(this.capacity, b.tokens + (now - b.updatedAt) * refillPerMs);
    b.updatedAt = now;
    if (b.tokens >= 1) {
      b.tokens -= 1;
      this.buckets.set(key, b);
      return { ok: true, retryAfterSeconds: 0, remaining: Math.floor(b.tokens) };
    }
    this.buckets.set(key, b);
    if (this.buckets.size > 10_000) this.prune(now);
    return { ok: false, retryAfterSeconds: Math.ceil((1 - b.tokens) / refillPerMs / 1000), remaining: 0 };
  }

  private prune(now: number) {
    for (const [k, b] of this.buckets) if (now - b.updatedAt > 10 * 60_000) this.buckets.delete(k);
  }
}

const g = globalThis as unknown as { __opsdeskLimiters?: Record<string, RateLimiter> };
g.__opsdeskLimiters ??= {};

// [burst capacity, refill per minute]. "auth" guards password sign-in (brute force); "demo" only
// switches between public demo accounts, so it just needs to stop floods.
export function limiter(name: "auth" | "demo" | "ai" | "write" | "import"): RateLimiter {
  const cfg = { auth: [5, 5], demo: [30, 30], ai: [20, 20], write: [60, 60], import: [10, 10] }[name] as [number, number];
  g.__opsdeskLimiters![name] ??= new RateLimiter(cfg[0], cfg[1]);
  return g.__opsdeskLimiters![name]!;
}

/** Clears all buckets. Used by tests and the demo reset. */
export function resetRateLimits(): void {
  g.__opsdeskLimiters = {};
}
