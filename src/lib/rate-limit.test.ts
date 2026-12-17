import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

describe("createRateLimiter", () => {
  it("blocks after the limit and resets after the window", () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000 });
    const t0 = 1_000_000;
    expect(limiter.hit("ip", t0).allowed).toBe(true);
    expect(limiter.hit("ip", t0 + 1).allowed).toBe(true);
    expect(limiter.hit("ip", t0 + 2).allowed).toBe(true);
    const blocked = limiter.hit("ip", t0 + 3);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBe(60);
    expect(limiter.hit("ip", t0 + 60_000).allowed).toBe(true);
  });

  it("tracks keys separately and can be reset", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
    expect(limiter.hit("a", 0).allowed).toBe(true);
    expect(limiter.hit("a", 1).allowed).toBe(false);
    expect(limiter.hit("b", 1).allowed).toBe(true);
    limiter.reset("a");
    expect(limiter.hit("a", 2).allowed).toBe(true);
  });
});
