import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AiRegionService, AiService } from '@app/ai';
import {
  RateLimiter,
  RegionGate,
  regionNotice,
  RegionVerdict,
} from '@app/common';
import { normalizeMessage } from '@app/contracts';
import { ErrorSignature, findSimilarSignatures } from '@app/database';
import { McpScope } from './mcp-tokens.service';
import { rankByWords } from './rank-by-words';

const MAX_SIGNATURES = 1000;
const MIN_SIMILARITY = 0.5;
const AI_SEARCHES_PER_DAY = 100;

export interface SimilarError {
  service: string;
  message: string;
  similarity: number;
  occurrences: number;
  firstSeen: Date;
  lastSeen: Date;
  incidents: ErrorSignature['incidents'];
}

export interface SimilarErrors {
  matchedBy: 'meaning' | 'words';
  /** Why the search compared words only, or null when it compared meaning. */
  notice: string | null;
  matches: SimilarError[];
}

/**
 * Finds past errors that resemble a text, for MCP clients. They connect
 * directly, not through the website, so their country is unknown. A model is
 * called only when the project owner's last sign-in came from an allowed
 * country, as in background work. Otherwise the search compares words.
 */
@Injectable()
export class SimilarErrorsService {
  constructor(
    @InjectModel(ErrorSignature.name)
    private readonly signatures: Model<ErrorSignature>,
    private readonly ai: AiService,
    private readonly regions: AiRegionService,
    private readonly gate: RegionGate,
    private readonly limiter: RateLimiter,
  ) {}

  /** Best matches first. `callerCountry` is set only when the website's proxy vouched for it. */
  async find(
    { projectId, user }: McpScope,
    text: string,
    limit: number,
    callerCountry: string | null,
  ): Promise<SimilarErrors> {
    const rows = await this.signatures
      .find({ projectId }, { embedding: 0 })
      .sort({ lastSeen: -1 })
      .limit(MAX_SIGNATURES)
      .lean();
    const normalized = normalizeMessage(text);
    const toMatch = (
      row: Omit<ErrorSignature, 'embedding'>,
      similarity: number,
    ): SimilarError => ({
      service: row.service,
      message: row.sampleMessage,
      similarity,
      occurrences: row.occurrences,
      firstSeen: row.firstSeen,
      lastSeen: row.lastSeen,
      incidents: row.incidents,
    });
    const byWords = (notice: string): SimilarErrors => ({
      matchedBy: 'words',
      notice,
      matches: rankByWords(normalized, rows, (r) => r.sampleMessage)
        .slice(0, limit)
        .map(({ item, score }) => toMatch(item, score)),
    });
    if (rows.length === 0)
      return { matchedBy: 'words', notice: null, matches: [] };

    // An error seen before already has a vector, so no model is needed.
    const known = rows.find(
      (r) =>
        r.normalizedMessage === normalized &&
        r.embeddingModel === this.ai.embeddingModel,
    );
    let vector = known
      ? (
          await this.signatures
            .findOne(
              { projectId, fingerprint: known.fingerprint },
              { embedding: 1 },
            )
            .lean()
        )?.embedding
      : undefined;
    if (!vector?.length) {
      if (user.isDemo)
        return byWords('The shared demo makes no AI calls for MCP clients.');
      const region = await this.regionFor(projectId, callerCountry);
      if (!region.live)
        return byWords(regionNotice(region) ?? 'AI is off for this project.');
      const { allowed } = await this.limiter.hit(
        `mcp:embed:${projectId}`,
        AI_SEARCHES_PER_DAY,
        86_400,
      );
      if (!allowed)
        return byWords('This project has used today’s AI searches.');
      vector = (await this.ai.embedErrorText(normalized, region))?.vector;
      if (!vector)
        return byWords('AI search is unavailable right now, or used up today.');
    }

    const found = await findSimilarSignatures(this.signatures, {
      projectId,
      vector,
      embeddingModel: this.ai.embeddingModel,
      limit,
      minSimilarity: MIN_SIMILARITY,
    });
    // Errors can lack a vector: stored moments ago, or while AI was off.
    if (found.matches.length === 0)
      return byWords('Nothing was close in meaning.');
    const byFingerprint = new Map(rows.map((r) => [r.fingerprint, r]));
    return {
      matchedBy: 'meaning',
      notice: null,
      matches: found.matches.flatMap((m) => {
        const row = byFingerprint.get(m.fingerprint);
        return row ? [toMatch(row, m.similarity)] : [];
      }),
    };
  }

  /** The owner's verdict, unless the caller is known to be somewhere AI may not run. */
  private async regionFor(
    projectId: string,
    callerCountry: string | null,
  ): Promise<RegionVerdict> {
    if (callerCountry) {
      const caller = this.gate.verdict(callerCountry);
      if (!caller.live) return caller;
    }
    return this.regions.forProject(projectId);
  }
}
