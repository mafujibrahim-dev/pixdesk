/**
 * Small fixed-window rate limiter kept in memory, for traffic that is only a nuisance (API calls,
 * lead forms). It starts over when the app restarts: signing in and the vault use
 * src/server/limits.ts (counted in the database).
 */
export type RateLimiter = {
  /** Records one attempt. Returns whether it is allowed and seconds until the window resets. */
  hit(key: string, now?: number): { allowed: boolean; retryAfterSec: number };
  reset(key: string): void;
};

export function createRateLimiter(opts: { limit: number; windowMs: number }): RateLimiter {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return {
    hit(key, now = Date.now()) {
      let bucket = buckets.get(key);
      if (!bucket || now >= bucket.resetAt) {
        bucket = { count: 0, resetAt: now + opts.windowMs };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      const allowed = bucket.count <= opts.limit;
      return { allowed, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
    },
    reset(key) {
      buckets.delete(key);
    },
  };
}
