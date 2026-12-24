import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.module';

/** Minimal Redis surface the gate needs (lets unit tests use an in-memory fake). */
export interface AlertGateStore {
  set(
    key: string,
    value: string,
    mode: 'EX',
    seconds: number,
    flag: 'NX',
  ): Promise<'OK' | null>;
  incrby(key: string, increment: number): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  del(...keys: string[]): Promise<number>;
  get(key: string): Promise<string | null>;
}

export interface GateDecision {
  /** True when this call claimed the gate: the caller must publish incident.triggered. */
  opened: boolean;
  /** Event id of the incident trigger that holds the gate (null if it expired meanwhile). */
  triggerEventId: string | null;
  /** Total alerts suppressed for the active incident so far, including this call. */
  suppressedCount: number;
}

/** Safety TTL: if a resolve message is ever lost, the gate reopens after 6 hours. */
export const ALERT_GATE_TTL_SECONDS = 6 * 60 * 60;

export const alertGateKeys = (projectId: string, service: string) => ({
  active: `incident:active:${projectId}:${service}`,
  suppressed: `incident:suppressed:${projectId}:${service}`,
});

/**
 * Debounces alerts per project + service. The first alert atomically claims the
 * gate (SET NX) and opens an incident; every further alert while the incident
 * is active is counted as a suppressed duplicate instead of paging again.
 * The database's partial unique index remains the final guarantee.
 */
@Injectable()
export class AlertGate {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  /**
   * Processes `alerts` alerts for one service: claims the gate for a new
   * incident if it is free, and counts every other alert as suppressed.
   */
  async evaluate(
    projectId: string,
    service: string,
    candidateEventId: string,
    alerts = 1,
  ): Promise<GateDecision> {
    return evaluateGate(
      this.redis,
      projectId,
      service,
      candidateEventId,
      alerts,
    );
  }

  /**
   * Decision for an alert whose first attempt already claimed the gate but may
   * have stopped before publishing. Null when this trigger does not hold it.
   */
  async resume(
    projectId: string,
    service: string,
    triggerEventId: string,
  ): Promise<GateDecision | null> {
    const keys = alertGateKeys(projectId, service);
    if ((await this.redis.get(keys.active)) !== triggerEventId) return null;
    const suppressed = await this.redis.get(keys.suppressed);
    return {
      opened: true,
      triggerEventId,
      suppressedCount: Number(suppressed ?? 0),
    };
  }

  /** Releases the gate when the incident resolves, so the next failure alerts again. */
  async release(projectId: string, service: string): Promise<void> {
    const keys = alertGateKeys(projectId, service);
    await this.redis.del(keys.active, keys.suppressed);
  }
}

/** Pure gate logic over a store; exported for unit tests. */
export async function evaluateGate(
  store: AlertGateStore,
  projectId: string,
  service: string,
  candidateEventId: string,
  alerts = 1,
): Promise<GateDecision> {
  if (alerts < 1)
    return { opened: false, triggerEventId: null, suppressedCount: 0 };
  const keys = alertGateKeys(projectId, service);
  const claimed = await store.set(
    keys.active,
    candidateEventId,
    'EX',
    ALERT_GATE_TTL_SECONDS,
    'NX',
  );
  if (claimed === 'OK') {
    await store.del(keys.suppressed);
    let suppressedCount = 0;
    if (alerts > 1) {
      suppressedCount = await store.incrby(keys.suppressed, alerts - 1);
      await store.expire(keys.suppressed, ALERT_GATE_TTL_SECONDS);
    }
    return { opened: true, triggerEventId: candidateEventId, suppressedCount };
  }
  const suppressedCount = await store.incrby(keys.suppressed, alerts);
  if (suppressedCount === alerts)
    await store.expire(keys.suppressed, ALERT_GATE_TTL_SECONDS);
  const triggerEventId = await store.get(keys.active);
  return { opened: false, triggerEventId, suppressedCount };
}
