import { AsyncLocalStorage } from 'async_hooks';
import { randomUUID } from 'crypto';

interface CorrelationStore {
  correlationId: string;
}

const storage = new AsyncLocalStorage<CorrelationStore>();

/** Header used to carry the correlation id over HTTP and AMQP. */
export const CORRELATION_HEADER = 'x-correlation-id';

/** Runs `fn` with the given correlation id available to logs and publishers. */
export function runWithCorrelation<T>(
  correlationId: string | undefined,
  fn: () => T,
): T {
  return storage.run({ correlationId: correlationId || randomUUID() }, fn);
}

/** Current correlation id, or undefined outside of a request or message. */
export function getCorrelationId(): string | undefined {
  return storage.getStore()?.correlationId;
}
