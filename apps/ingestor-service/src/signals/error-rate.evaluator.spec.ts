import { z } from 'zod';
import { alertsForBurst, triggerIdFor } from './error-rate.evaluator';

describe('alertsForBurst', () => {
  it.each([
    // total, added, threshold, alerts
    [4, 4, 5, 0],
    [5, 1, 5, 1],
    [8, 8, 5, 4],
    [9, 2, 5, 2],
    [1, 1, 1, 1],
  ])('total %i, added %i, threshold %i → %i', (total, added, threshold, n) => {
    expect(alertsForBurst(total, added, threshold)).toBe(n);
  });

  it('counts the same alerts however errors are batched', () => {
    const single = alertsForBurst(17, 17, 5);
    let total = 0;
    let split = 0;
    for (const batch of [3, 1, 6, 2, 5]) {
      total += batch;
      split += alertsForBurst(total, batch, 5);
    }
    expect(split).toBe(single);
  });
});

describe('triggerIdFor', () => {
  it('is a valid, stable UUID that differs per batch and service', () => {
    const id = triggerIdFor('evt', 'api');
    expect(z.string().uuid().safeParse(id).success).toBe(true);
    expect(triggerIdFor('evt', 'api')).toBe(id);
    expect(triggerIdFor('evt', 'web')).not.toBe(id);
    expect(triggerIdFor('evt2', 'api')).not.toBe(id);
  });
});
