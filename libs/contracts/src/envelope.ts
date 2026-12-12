import { randomUUID } from 'crypto';
import { z } from 'zod';
import { EVENT_SCHEMAS, EventInput, EventPayload, EventType } from './events';

/** An envelope as published (payload may omit fields that have defaults). */
export interface OutgoingEnvelope<T extends EventType = EventType> extends Omit<
  EventEnvelope<T>,
  'payload'
> {
  payload: EventInput<T>;
}

export interface EventEnvelope<T extends EventType = EventType> {
  /** Unique event id. Consumers use it as the idempotency key. */
  id: string;
  type: T;
  version: 1;
  occurredAt: string;
  /** Follows one chain of work (e.g. a simulated incident) across services. */
  correlationId: string;
  /** Service that produced the event. */
  source: string;
  payload: EventPayload<T>;
}

const envelopeSchema = z.object({
  id: z.string().uuid(),
  type: z.string(),
  version: z.literal(1),
  occurredAt: z.string(),
  correlationId: z.string().min(1).max(128),
  source: z.string().min(1).max(64),
  payload: z.unknown(),
});

/** Thrown when a message can never be processed; it goes straight to the DLQ. */
export class PoisonMessageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PoisonMessageError';
  }
}

/** Builds a new envelope with a fresh id. */
export function createEnvelope<T extends EventType>(
  type: T,
  payload: EventInput<T>,
  meta: { correlationId?: string; source: string; id?: string },
): OutgoingEnvelope<T> {
  return {
    id: meta.id ?? randomUUID(),
    type,
    version: 1,
    occurredAt: new Date().toISOString(),
    correlationId: meta.correlationId ?? randomUUID(),
    source: meta.source,
    payload,
  };
}

/**
 * Validates an incoming message against the envelope and the payload schema for
 * the expected type. Throws {@link PoisonMessageError} on any mismatch.
 */
export function parseEnvelope<T extends EventType>(
  expected: T | readonly T[],
  raw: unknown,
): EventEnvelope<T> {
  const env = envelopeSchema.safeParse(raw);
  if (!env.success) {
    throw new PoisonMessageError(`Invalid envelope: ${env.error.message}`);
  }
  const allowed: readonly string[] = Array.isArray(expected)
    ? expected
    : [expected];
  if (!allowed.includes(env.data.type)) {
    throw new PoisonMessageError(`Unexpected event type "${env.data.type}"`);
  }
  const type = env.data.type as T;
  const payload = EVENT_SCHEMAS[type].safeParse(env.data.payload);
  if (!payload.success) {
    throw new PoisonMessageError(
      `Invalid ${type} payload: ${payload.error.message}`,
    );
  }
  return {
    ...env.data,
    type,
    version: 1,
    payload: payload.data as EventPayload<T>,
  };
}
