import {
  RabbitMQModule as GolevelupRabbitMQModule,
  MessageHandlerErrorBehavior,
} from '@golevelup/nestjs-rabbitmq';
import { DynamicModule, Global, Module, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ERROR_REPORTER } from '@app/common';
import { EventPublisher } from './event-publisher.service';
import { SelfReporter } from './self-reporter.service';
import { MessageProcessor } from './message-processor.service';
import {
  DLQ_QUEUE,
  DLQ_ROUTING_KEY,
  EXCHANGES,
  QUEUES,
  WORK_QUEUE_OPTIONS,
  retryQueueName,
  retryQueueOptions,
} from './rabbitmq.constants';

/**
 * Declares the whole topology up front (exchanges, work queues with their
 * bindings, retry queues and the DLQ) so that publishers never publish into an
 * exchange that has no bound queue, whichever service starts first.
 */
function amqpModule(serviceName: string): DynamicModule {
  return GolevelupRabbitMQModule.forRootAsync({
    useFactory: (config: ConfigService) => ({
      name: serviceName,
      uri: config.getOrThrow<string>('RABBITMQ_URL'),
      prefetchCount: config.get<number>('RABBITMQ_PREFETCH') ?? 10,
      // Handlers catch their own errors (see MessageProcessor). This is only a
      // safety net: never requeue in a tight loop, dead-letter instead.
      defaultSubscribeErrorBehavior: MessageHandlerErrorBehavior.NACK,
      defaultPublishOptions: {
        persistent: true,
        contentType: 'application/json',
      },
      connectionInitOptions: { wait: true, timeout: 30000, reject: true },
      connectionManagerOptions: {
        heartbeatIntervalInSeconds: 30,
        reconnectTimeInSeconds: 5,
        connectionOptions: {
          clientProperties: { connection_name: `pulseboard:${serviceName}` },
        },
      },
      exchanges: [
        { name: EXCHANGES.CONFIG, type: 'fanout', options: { durable: true } },
        {
          name: EXCHANGES.TELEMETRY,
          type: 'topic',
          options: { durable: true },
        },
        { name: EXCHANGES.EVENTS, type: 'topic', options: { durable: true } },
        { name: EXCHANGES.RETRY, type: 'direct', options: { durable: true } },
        { name: EXCHANGES.DLX, type: 'topic', options: { durable: true } },
      ],
      queues: [
        ...Object.values(QUEUES).flatMap((queue) => [
          {
            name: queue.name,
            exchange: queue.exchange,
            routingKey:
              queue.exchange === EXCHANGES.CONFIG ? '' : [...queue.routingKeys],
            options: WORK_QUEUE_OPTIONS,
          },
          {
            name: retryQueueName(queue.name),
            exchange: EXCHANGES.RETRY,
            routingKey: queue.name,
            options: retryQueueOptions(queue.name),
          },
        ]),
        {
          name: DLQ_QUEUE,
          exchange: EXCHANGES.DLX,
          routingKey: DLQ_ROUTING_KEY,
          options: { durable: true },
        },
      ],
      enableControllerDiscovery: false,
    }),
    inject: [ConfigService],
  });
}

/**
 * golevelup keeps a process-wide "handlers registered" flag. Several services
 * share one process in the single-container runtime, so the flag is cleared
 * before each application bootstraps; handlers are still bound only to their
 * own service's connection (see subscribeTo).
 */
function allowHandlerRegistration(): void {
  (
    GolevelupRabbitMQModule as unknown as { bootstrapped: boolean }
  ).bootstrapped = false;
}

@Global()
@Module({})
export class RabbitMQModule implements OnModuleInit {
  /** RabbitMQ for one service: connection, topology, publisher and processor. */
  static forService(serviceName: string): DynamicModule {
    const amqp = amqpModule(serviceName);
    return {
      module: RabbitMQModule,
      imports: [amqp],
      providers: [
        EventPublisher,
        MessageProcessor,
        SelfReporter,
        { provide: ERROR_REPORTER, useExisting: SelfReporter },
      ],
      exports: [amqp, EventPublisher, MessageProcessor, ERROR_REPORTER],
    };
  }

  /** Runs before golevelup's onApplicationBootstrap for this application. */
  onModuleInit(): void {
    allowHandlerRegistration();
  }
}
