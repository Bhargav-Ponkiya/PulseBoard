import { HttpException, HttpStatus } from '@nestjs/common';

const MAX_KEYS = 10_000;

/**
 * Fixed-window limit held in this process. MCP clients call often, and the
 * Redis limiter spends several commands per call from a small monthly budget.
 * With several instances, each one allows the full limit.
 */
export class WindowLimiter {
  private readonly windows = new Map<
    string,
    { count: number; endsAt: number }
  >();

  constructor(
    private readonly limit: number,
    private readonly windowSeconds: number,
  ) {}

  /** Counts one call; returns 0 when allowed, otherwise the seconds to wait. */
  hit(key: string, now = Date.now()): number {
    let window = this.windows.get(key);
    if (!window || window.endsAt <= now) {
      this.makeRoom(now);
      window = { count: 0, endsAt: now + this.windowSeconds * 1000 };
      // Deleting first moves the key to the end, so the oldest window stays first.
      this.windows.delete(key);
      this.windows.set(key, window);
    }
    window.count += 1;
    return window.count <= this.limit
      ? 0
      : Math.ceil((window.endsAt - now) / 1000);
  }

  /** Keeps memory bounded: drops finished windows, then the oldest one if still full. */
  private makeRoom(now: number): void {
    if (this.windows.size < MAX_KEYS) return;
    for (const [key, window] of this.windows) {
      if (window.endsAt > now && this.windows.size < MAX_KEYS) break;
      this.windows.delete(key);
    }
  }
}

/** The 429 for a caller that has to wait. */
export function tooManyRequests(seconds: number): HttpException {
  return new HttpException(
    `Too many requests. Try again in ${seconds}s.`,
    HttpStatus.TOO_MANY_REQUESTS,
  );
}
