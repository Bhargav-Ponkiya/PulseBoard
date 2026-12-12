import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type MetricDocument = HydratedDocument<Metric>;

export const METRIC_TTL_SECONDS = 7 * 24 * 60 * 60;

/** One uptime check result. Expires after 7 days. */
@Schema({ collection: 'metrics', timestamps: false, versionKey: false })
export class Metric {
  /** Id of the metric.recorded event; unique so redelivery is a no-op. */
  @Prop({ type: String, required: true, unique: true })
  eventId: string;

  @Prop({ type: String, required: true })
  monitorId: string;

  @Prop({ type: String, required: true })
  projectId: string;

  @Prop({ type: String, required: true, default: 'default' })
  service: string;

  @Prop({ type: String, required: true, enum: ['UP', 'DOWN'] })
  status: string;

  @Prop({ type: Number, default: null })
  statusCode: number | null;

  @Prop({ type: Number, required: true })
  latencyMs: number;

  @Prop({ type: String, default: null })
  errorCode: string | null;

  @Prop({ type: Date, required: true })
  timestamp: Date;
}

export const MetricSchema = SchemaFactory.createForClass(Metric);

MetricSchema.index({ monitorId: 1, timestamp: -1 });
MetricSchema.index({ projectId: 1, timestamp: -1 });
MetricSchema.index(
  { timestamp: 1 },
  { expireAfterSeconds: METRIC_TTL_SECONDS },
);
