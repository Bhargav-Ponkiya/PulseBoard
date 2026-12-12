import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type ErrorSignatureDocument = HydratedDocument<ErrorSignature>;

export const ERROR_SIGNATURE_COLLECTION = 'error_signatures';
export const ERROR_SIGNATURE_VECTOR_INDEX = 'error_signature_vectors';
export const EMBEDDING_DIMENSIONS = 768;

/**
 * One distinct error (grouped by fingerprint) per project. Unlike raw logs this
 * does not expire: it carries the embedding used for "similar past errors" and,
 * once an incident is resolved, that incident's root cause, so future incidents
 * can learn from it. One embedding per distinct error keeps Gemini calls and
 * storage small.
 */
@Schema({
  collection: ERROR_SIGNATURE_COLLECTION,
  timestamps: false,
  versionKey: false,
})
export class ErrorSignature {
  @Prop({ type: String, required: true })
  projectId: string;

  @Prop({ type: String, required: true })
  service: string;

  @Prop({ type: String, required: true })
  fingerprint: string;

  @Prop({ type: String, required: true })
  normalizedMessage: string;

  @Prop({ type: String, required: true })
  sampleMessage: string;

  @Prop({ type: Number, default: 0 })
  occurrences: number;

  @Prop({ type: Date, required: true })
  firstSeen: Date;

  @Prop({ type: Date, required: true })
  lastSeen: Date;

  @Prop({ type: [Number], default: undefined })
  embedding?: number[];

  @Prop({ type: String, default: null })
  embeddingModel: string | null;

  @Prop({
    type: [
      {
        incidentId: String,
        title: String,
        occurredAt: Date,
        resolvedAt: Date,
        resolution: String,
        _id: false,
      },
    ],
    default: [],
  })
  incidents: Array<{
    incidentId: string;
    title: string;
    occurredAt: Date;
    resolvedAt: Date | null;
    resolution: string | null;
  }>;
}

export const ErrorSignatureSchema =
  SchemaFactory.createForClass(ErrorSignature);

ErrorSignatureSchema.index({ projectId: 1, fingerprint: 1 }, { unique: true });
ErrorSignatureSchema.index({ projectId: 1, lastSeen: -1 });
