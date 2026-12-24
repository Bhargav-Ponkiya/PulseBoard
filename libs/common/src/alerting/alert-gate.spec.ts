import {
  ALERT_GATE_TTL_SECONDS,
  alertGateKeys,
  AlertGateStore,
  evaluateGate,
} from './alert-gate';

class MemoryStore implements AlertGateStore {
  readonly values = new Map<string, string>();
  readonly ttl = new Map<string, number>();
  set(key: string, value: string, _mode: 'EX', seconds: number) {
    if (this.values.has(key)) return Promise.resolve(null);
    this.values.set(key, value);
    this.ttl.set(key, seconds);
    return Promise.resolve('OK' as const);
  }
  incrby(key: string, by: number) {
    const next = Number(this.values.get(key) ?? 0) + by;
    this.values.set(key, String(next));
    return Promise.resolve(next);
  }
  expire(key: string, seconds: number) {
    this.ttl.set(key, seconds);
    return Promise.resolve(1);
  }
  del(...keys: string[]) {
    keys.forEach((k) => this.values.delete(k));
    return Promise.resolve(keys.length);
  }
  get(key: string) {
    return Promise.resolve(this.values.get(key) ?? null);
  }
}

describe('alert gate (debounce)', () => {
  let store: MemoryStore;
  beforeEach(() => (store = new MemoryStore()));

  it('opens once and counts every later alert as suppressed', async () => {
    const first = await evaluateGate(store, 'p', 'api', 'evt-1');
    expect(first).toEqual({
      opened: true,
      triggerEventId: 'evt-1',
      suppressedCount: 0,
    });
    await evaluateGate(store, 'p', 'api', 'evt-2');
    const third = await evaluateGate(store, 'p', 'api', 'evt-3', 5);
    expect(third).toEqual({
      opened: false,
      triggerEventId: 'evt-1',
      suppressedCount: 6,
    });
  });

  it('opens with the rest of a burst already suppressed', async () => {
    const decision = await evaluateGate(store, 'p', 'api', 'evt-1', 4);
    expect(decision).toMatchObject({ opened: true, suppressedCount: 3 });
  });

  it('lets exactly one of many concurrent alerts through', async () => {
    const decisions = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        evaluateGate(store, 'p', 'api', `evt-${i}`),
      ),
    );
    expect(decisions.filter((d) => d.opened)).toHaveLength(1);
    expect(await store.get(alertGateKeys('p', 'api').suppressed)).toBe('49');
  });

  it('keeps projects and services independent', async () => {
    await evaluateGate(store, 'p', 'api', 'a');
    expect((await evaluateGate(store, 'p', 'web', 'b')).opened).toBe(true);
    expect((await evaluateGate(store, 'q', 'api', 'c')).opened).toBe(true);
  });

  it('expires both keys so a lost resolve cannot mute a service forever', async () => {
    await evaluateGate(store, 'p', 'api', 'a');
    await evaluateGate(store, 'p', 'api', 'b');
    const keys = alertGateKeys('p', 'api');
    expect(store.ttl.get(keys.active)).toBe(ALERT_GATE_TTL_SECONDS);
    expect(store.ttl.get(keys.suppressed)).toBe(ALERT_GATE_TTL_SECONDS);
  });

  it('does nothing for zero alerts', async () => {
    expect((await evaluateGate(store, 'p', 'api', 'a', 0)).opened).toBe(false);
    expect(store.values.size).toBe(0);
  });
});
