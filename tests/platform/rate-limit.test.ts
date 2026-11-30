import { describe, expect, it } from "vitest";
import { InMemoryRateLimiter } from "../../src/platform/rate-limit.js";

describe("InMemoryRateLimiter", () => {
  it("allows only the configured number of requests per window", async () => {
    const limiter = new InMemoryRateLimiter(2, 60_000);
    await expect(limiter.allow("api-key-1")).resolves.toBe(true);
    await expect(limiter.allow("api-key-1")).resolves.toBe(true);
    await expect(limiter.allow("api-key-1")).resolves.toBe(false);
    await expect(limiter.allow("api-key-2")).resolves.toBe(true);
  });
});
