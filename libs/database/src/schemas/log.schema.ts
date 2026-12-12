import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type LogDocument = HydratedDocument<Log>;

export const LOG_TTL_SECONDS = 14 * 24 * 60 * 60;

/** One application log line. Raw lines expire after 14 days; error signatures do not. */
@Schema({ collection: 'logs', timestamps: false, versionKey: false })
export class Log {
  /** `<eventId>:<index>`; unique so a redelivered batch is not stored twice. */
  @Prop({ type: String, required: true, unique: true })
  ingestId: string;

  @Prop({ type: String, required: true })
  projectId: string;

  @Prop({ type: String, required: true, default: 'default' })
  service: string;

  @Prop({
    type: String,
    required: true,
    enum: ['debug', 'info', 'warn', 'error', 'fatal'],
  })
  level: string;

  @Prop({ type: String, required: true })
  message: string;

  @Prop({ type: String, required: true })
  fingerprint: string;

  @Prop({ type: Object, default: {} })
  metadata: Record<string, unknown>;

  @Prop({ type: String, default: null })
  traceId: string | null;

  @Prop({ type: String, default: null })
  correlationId: string | null;

  @Prop({ type: Date, required: true })
  timestamp: Date;
}

export const LogSchema = SchemaFactory.createForClass(Log);

LogSchema.index({ projectId: 1, timestamp: -1 });
LogSchema.index({ projectId: 1, service: 1, level: 1, timestamp: -1 });
LogSchema.index({ projectId: 1, fingerprint: 1, timestamp: -1 });
LogSchema.index({ timestamp: 1 }, { expireAfterSeconds: LOG_TTL_SECONDS });
