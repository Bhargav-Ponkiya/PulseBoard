import { WindowLimiter } from './window-limiter';

describe('WindowLimiter', () => {
  it('allows the limit, then says how long to wait, then starts again', () => {
    const limiter = new WindowLimiter(2, 60);
    expect(limiter.hit('a', 0)).toBe(0);
    expect(limiter.hit('a', 0)).toBe(0);
    expect(limiter.hit('a', 15_000)).toBe(45);
    expect(limiter.hit('b', 15_000)).toBe(0);
    expect(limiter.hit('a', 60_000)).toBe(0);
  });

  it('forgets the oldest callers instead of growing without end', () => {
    const limiter = new WindowLimiter(1, 60);
    limiter.hit('first', 0);
    for (let i = 0; i < 10_000; i += 1) limiter.hit(`caller-${i}`, 1);
    expect(limiter.hit('caller-9999', 2)).toBeGreaterThan(0);
    expect(limiter.hit('first', 2)).toBe(0);
  });
});
