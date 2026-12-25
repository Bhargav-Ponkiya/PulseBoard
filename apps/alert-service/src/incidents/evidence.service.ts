import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { extractFilePaths } from '@app/contracts';
import { EvidenceItem, Log } from '@app/database';

/** Minutes of logs before the incident that are searched for evidence. */
export const EVIDENCE_LOOKBACK_MINUTES = 15;
const MAX_GROUPS = 5;

interface GroupRow {
  _id: string;
  count: number;
  firstSeen: Date;
  earliest: Date[];
  lastSeen: Date;
  level: string;
  message: string;
  sampleLogId: string;
  metadata: Record<string, unknown> | null;
}

/** Collects the error groups that explain an incident from the stored logs. */
@Injectable()
export class EvidenceService {
  constructor(@InjectModel(Log.name) private readonly logs: Model<Log>) {}

  /** Returns up to 5 error groups for the service around the incident start, most frequent first. */
  async collect(
    projectId: string,
    service: string,
    startedAt: Date,
  ): Promise<EvidenceItem[]> {
    const from = new Date(
      startedAt.getTime() - EVIDENCE_LOOKBACK_MINUTES * 60_000,
    );
    const to = new Date(startedAt.getTime() + 5 * 60_000);
    const rows = await this.logs.aggregate<GroupRow>([
      {
        $match: {
          projectId,
          service,
          level: { $in: ['error', 'fatal'] },
          timestamp: { $gte: from, $lte: to },
        },
      },
      { $sort: { timestamp: -1 } },
      {
        $group: {
          _id: '$fingerprint',
          count: { $sum: 1 },
          firstSeen: { $min: '$timestamp' },
          earliest: { $minN: { input: '$timestamp', n: 3 } },
          lastSeen: { $max: '$timestamp' },
          level: { $first: '$level' },
          message: { $first: '$message' },
          sampleLogId: { $first: '$ingestId' },
          metadata: { $first: '$metadata' },
        },
      },
      { $sort: { count: -1, lastSeen: -1 } },
      { $limit: MAX_GROUPS },
    ]);
    return rows.map((row, index) => {
      const stack =
        typeof row.metadata?.stack === 'string'
          ? row.metadata.stack.slice(0, 3000)
          : null;
      return {
        ref: `E${index + 1}`,
        fingerprint: row._id,
        service,
        level: row.level,
        message: row.message.slice(0, 2000),
        count: row.count,
        firstSeen: row.firstSeen.toISOString(),
        began: new Date(
          Math.max(...row.earliest.map((t) => t.getTime())),
        ).toISOString(),
        lastSeen: row.lastSeen.toISOString(),
        sampleLogId: row.sampleLogId,
        stack,
        filePaths: extractFilePaths(`${row.message}\n${stack ?? ''}`).slice(
          0,
          10,
        ),
      };
    });
  }
}
