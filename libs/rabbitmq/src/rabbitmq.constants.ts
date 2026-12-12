import type { EventType } from '@app/contracts';

/**
 * RabbitMQ topology. Every queue is durable, dead-letters to `pulse.dlx`, and
 * has a sibling `<queue>.retry` queue used for delayed retries with backoff:
 *
 *   consumer fails → publish to pulse.retry (routing key = queue name)
 *   → <queue>.retry holds it for `expiration` ms → dead-letters back to <queue>
 *   → after MAX_ATTEMPTS the message is published to pulse.dlx → dlq.general
 */
export const EXCHANGES = {
  CONFIG: 'pulse.config',
  TELEMETRY: 'pulse.telemetry',
  EVENTS: 'pulse.events',
  RETRY: 'pulse.retry',
  DLX: 'pulse.dlx',
} as const;

export const DLQ_QUEUE = 'dlq.general';
export const DLQ_ROUTING_KEY = 'dlq';

/** Routing key for each event type (equal to the type for readability). */
export const ROUTING_KEYS: { [K in EventType]: K } = {
  'metric.recorded': 'metric.recorded',
  'log.received': 'log.received',
  'incident.triggered': 'incident.triggered',
  'incident.alert_suppressed': 'incident.alert_suppressed',
  'incident.resolved': 'incident.resolved',
  'incident.rca_requested': 'incident.rca_requested',
  'monitor.config_changed': 'monitor.config_changed',
};

/** Which exchange each event type is published to. */
export const EVENT_EXCHANGE: { [K in EventType]: string } = {
  'metric.recorded': EXCHANGES.TELEMETRY,
  'log.received': EXCHANGES.TELEMETRY,
  'incident.triggered': EXCHANGES.EVENTS,
  'incident.alert_suppressed': EXCHANGES.EVENTS,
  'incident.resolved': EXCHANGES.EVENTS,
  'incident.rca_requested': EXCHANGES.EVENTS,
  'monitor.config_changed': EXCHANGES.CONFIG,
};

/** Name of the AMQP connection that consumes a queue (one per consuming service). */
export function queueConsumer(queueName: string): string {
  if (queueName.startsWith('poller.')) return 'poller-service';
  if (queueName.startsWith('ingestor.')) return 'ingestor-service';
  if (queueName.startsWith('alerter.')) return 'alert-service';
  return 'default';
}

export interface QueueDefinition {
  name: string;
  exchange: string;
  routingKeys: EventType[];
  /** Total delivery attempts before the message is parked in the DLQ. */
  maxAttempts: number;
}

export const QUEUES = {
  POLLER_CONFIG: {
    name: 'poller.monitor-config',
    exchange: EXCHANGES.CONFIG,
    routingKeys: ['monitor.config_changed'],
    maxAttempts: 5,
  },
  INGESTOR_METRICS: {
    name: 'ingestor.metrics',
    exchange: EXCHANGES.TELEMETRY,
    routingKeys: ['metric.recorded'],
    maxAttempts: 5,
  },
  INGESTOR_LOGS: {
    name: 'ingestor.logs',
    exchange: EXCHANGES.TELEMETRY,
    routingKeys: ['log.received'],
    maxAttempts: 5,
  },
  ALERTER_INCIDENTS: {
    name: 'alerter.incidents',
    exchange: EXCHANGES.EVENTS,
    routingKeys: ['incident.triggered', 'incident.alert_suppressed'],
    maxAttempts: 5,
  },
  ALERTER_RCA: {
    name: 'alerter.rca',
    exchange: EXCHANGES.EVENTS,
    routingKeys: ['incident.rca_requested'],
    maxAttempts: 3,
  },
  ALERTER_RESOLVED: {
    name: 'alerter.resolved',
    exchange: EXCHANGES.EVENTS,
    routingKeys: ['incident.resolved'],
    maxAttempts: 5,
  },
} as const satisfies Record<string, QueueDefinition>;

/** Delay before attempt n+1 (index = attempts already made − 1). */
export const RETRY_BACKOFF_MS = [1000, 5000, 15000, 60000] as const;

/** Arguments shared by every work queue. Must stay identical everywhere it is declared. */
export const WORK_QUEUE_OPTIONS = {
  durable: true,
  deadLetterExchange: EXCHANGES.DLX,
  deadLetterRoutingKey: DLQ_ROUTING_KEY,
} as const;

/** Arguments for the `<queue>.retry` holding queue of a work queue. */
export function retryQueueOptions(queueName: string): {
  durable: true;
  deadLetterExchange: string;
  deadLetterRoutingKey: string;
} {
  return {
    durable: true,
    deadLetterExchange: '',
    deadLetterRoutingKey: queueName,
  };
}

export const retryQueueName = (queueName: string): string =>
  `${queueName}.retry`;
