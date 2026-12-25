import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { AnyBulkWriteOperation, Connection, Model } from 'mongoose';
import { AiRegionService, AiService } from '@app/ai';
import { normalizeMessage } from '@app/contracts';
import { ensureSignatureVectorIndex, ErrorSignature } from '@app/database';
import { errorMessage } from '@app/common';

export interface ErrorLogForSignature {
  service: string;
  message: string;
  fingerprint: string;
  timestamp: Date;
}

const BACKFILL_INTERVAL_MS = 10 * 60 * 1000;
const BACKFILL_BATCH = 20;
/** How long the backfill leaves a project alone after its region ruled AI out. */
const BLOCKED_MS = 60 * 60 * 1000;

/**
 * Maintains one document per distinct error (fingerprint) and its embedding.
 * Embeddings are computed once per new error, not per log line, which keeps
 * Gemini usage and Atlas storage small. A periodic backfill retries errors
 * whose embedding failed or that predate a change of embedding model.
 */
@Injectable()
export class SignatureService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(SignatureService.name);
  private readonly queue: Array<{ projectId: string; fingerprint: string }> =
    [];
  private readonly blockedUntil = new Map<string, number>();
  private draining = false;
  private backfillTimer: NodeJS.Timeout | null = null;

  constructor(
    @InjectModel(ErrorSignature.name)
    private readonly signatures: Model<ErrorSignature>,
    @InjectConnection() private readonly connection: Connection,
    private readonly ai: AiService,
    private readonly regions: AiRegionService,
  ) {}

  /** Ensures the vector index exists and starts the embedding backfill loop. */
  onApplicationBootstrap(): void {
    void ensureSignatureVectorIndex(this.connection);
    this.backfillTimer = setInterval(
      () => void this.backfill(),
      BACKFILL_INTERVAL_MS,
    );
    this.backfillTimer.unref();
  }

  /** Stops the backfill loop. */
  onApplicationShutdown(): void {
    if (this.backfillTimer) clearInterval(this.backfillTimer);
  }

  /** Upserts signatures for a batch of error logs and queues embeddings for new ones. */
  async record(projectId: string, logs: ErrorLogForSignature[]): Promise<void> {
    if (logs.length === 0) return;
    const grouped = new Map<
      string,
      { log: ErrorLogForSignature; count: number; first: Date; last: Date }
    >();
    for (const log of logs) {
      const entry = grouped.get(log.fingerprint);
      if (entry) {
        entry.count += 1;
        if (log.timestamp < entry.first) entry.first = log.timestamp;
        if (log.timestamp > entry.last) entry.last = log.timestamp;
      } else {
        grouped.set(log.fingerprint, {
          log,
          count: 1,
          first: log.timestamp,
          last: log.timestamp,
        });
      }
    }
    const operations: AnyBulkWriteOperation<ErrorSignature>[] = [
      ...grouped.values(),
    ].map(({ log, count, first, last }) => ({
      updateOne: {
        filter: { projectId, fingerprint: log.fingerprint },
        update: {
          $setOnInsert: {
            projectId,
            fingerprint: log.fingerprint,
            service: log.service,
            normalizedMessage: normalizeMessage(log.message),
            sampleMessage: log.message.slice(0, 2000),
            embeddingModel: null,
            incidents: [],
          },
          $inc: { occurrences: count },
          $min: { firstSeen: first },
          $max: { lastSeen: last },
        },
        upsert: true,
      },
    }));
    const result = await this.signatures.bulkWrite(operations, {
      ordered: false,
    });
    const inserted = Object.values(result.upsertedIds ?? {});
    if (inserted.length > 0) {
      const created = await this.signatures
        .find({ _id: { $in: inserted } }, { projectId: 1, fingerprint: 1 })
        .lean();
      for (const s of created)
        this.queue.push({ projectId: s.projectId, fingerprint: s.fingerprint });
      void this.drain();
    }
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length > 0) {
        const next = this.queue.shift();
        if (next) await this.embedOne(next.projectId, next.fingerprint);
      }
    } finally {
      this.draining = false;
    }
  }

  /** Embeds one signature's normalised message; leaves it for the backfill on failure. */
  private async embedOne(
    projectId: string,
    fingerprint: string,
  ): Promise<void> {
    const region = await this.regions.forProject(projectId);
    if (!region.live) {
      this.blockedUntil.set(projectId, Date.now() + BLOCKED_MS);
      return;
    }
    const signature = await this.signatures
      .findOne({ projectId, fingerprint }, { normalizedMessage: 1, service: 1 })
      .lean();
    if (!signature) return;
    const result = await this.ai.embedErrorText(
      `${signature.service}: ${signature.normalizedMessage}`,
      region,
    );
    if (!result) return;
    await this.signatures.updateOne(
      { projectId, fingerprint },
      { $set: { embedding: result.vector, embeddingModel: result.model } },
    );
  }

  private async backfill(): Promise<void> {
    try {
      for (const [projectId, until] of this.blockedUntil)
        if (until <= Date.now()) this.blockedUntil.delete(projectId);
      const missing = await this.signatures
        .find(
          {
            embeddingModel: { $ne: this.ai.embeddingModel },
            projectId: { $nin: [...this.blockedUntil.keys()] },
          },
          { projectId: 1, fingerprint: 1 },
        )
        .sort({ lastSeen: -1 })
        .limit(BACKFILL_BATCH)
        .lean();
      for (const s of missing)
        this.queue.push({ projectId: s.projectId, fingerprint: s.fingerprint });
      await this.drain();
    } catch (error) {
      this.logger.warn(`Embedding backfill failed: ${errorMessage(error)}`);
    }
  }
}
