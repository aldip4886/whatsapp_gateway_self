export interface RateLimiter {
  allow(key: string): Promise<boolean>;
}

const CLEANUP_SIZE = 1_000;

export class InMemoryRateLimiter implements RateLimiter {
  private readonly counts = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly limit: number, private readonly windowMs: number) {}

  async allow(key: string): Promise<boolean> {
    const now = Date.now();
    const current = this.counts.get(key);
    if (!current || current.resetAt <= now) {
      if (this.counts.size >= CLEANUP_SIZE) {
        for (const [expired, { resetAt }] of this.counts) if (resetAt <= now) this.counts.delete(expired);
      }
      this.counts.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (current.count >= this.limit) return false;
    current.count += 1;
    return true;
  }
}
