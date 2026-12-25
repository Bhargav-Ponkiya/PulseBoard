import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AiService } from '@app/ai';
import { RegionVerdict } from '@app/common';
import {
  ErrorSignature,
  findSimilarSignatures,
  SimilarIncident,
} from '@app/database';

/** Minimum cosine similarity for a past error to be shown as "similar". */
export const MIN_SIMILARITY = 0.75;

/** Finds past incidents whose errors resemble the current one (vector search over error signatures). */
@Injectable()
export class SimilarityService {
  constructor(
    @InjectModel(ErrorSignature.name)
    private readonly signatures: Model<ErrorSignature>,
    private readonly ai: AiService,
  ) {}

  /**
   * Returns up to 3 past incidents for the incident's main error, excluding
   * itself: first those with exactly the same error signature, then those
   * whose error text is semantically close (vector search).
   */
  async findSimilar(
    projectId: string,
    fingerprint: string,
    currentIncidentId: string,
    region: RegionVerdict,
  ): Promise<SimilarIncident[]> {
    const signature = await this.signatures
      .findOne({ projectId, fingerprint })
      .lean();
    if (!signature) return [];
    let vector =
      signature.embeddingModel === this.ai.embeddingModel
        ? signature.embedding
        : undefined;
    if (!vector || vector.length === 0) {
      const embedded = await this.ai.embedErrorText(
        `${signature.service}: ${signature.normalizedMessage}`,
        region,
      );
      if (embedded) {
        vector = embedded.vector;
        await this.signatures.updateOne(
          { projectId, fingerprint },
          {
            $set: {
              embedding: embedded.vector,
              embeddingModel: embedded.model,
            },
          },
        );
      }
    }

    // Without a vector, repeats of exactly the same error are still found.
    const { method, matches } = vector?.length
      ? await findSimilarSignatures(this.signatures, {
          projectId,
          vector,
          embeddingModel: this.ai.embeddingModel,
          excludeFingerprints: [fingerprint],
          limit: 3,
          minSimilarity: MIN_SIMILARITY,
          withIncidentsOnly: true,
        })
      : { method: 'cosine_fallback' as const, matches: [] };

    const exact = [...(signature.incidents ?? [])]
      .filter((i) => i.incidentId !== currentIncidentId)
      .sort(
        (a, b) =>
          new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
      )
      .slice(0, 1)
      .map((past) => ({
        incidentId: past.incidentId,
        title: past.title,
        similarity: 1,
        message: signature.sampleMessage.slice(0, 500),
        occurredAt: new Date(past.occurredAt).toISOString(),
        resolution: past.resolution,
        method: 'exact_signature' as const,
      }));

    const semantic = matches
      .map((match) => {
        const past = [...match.incidents]
          .filter((i) => i.incidentId !== currentIncidentId)
          .sort(
            (a, b) =>
              new Date(b.occurredAt).getTime() -
              new Date(a.occurredAt).getTime(),
          )[0];
        return past ? { match, past } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .map(({ match, past }) => ({
        incidentId: past.incidentId,
        title: past.title,
        similarity: match.similarity,
        message: match.sampleMessage.slice(0, 500),
        occurredAt: new Date(past.occurredAt).toISOString(),
        resolution: past.resolution,
        method,
      }));

    return [...exact, ...semantic]
      .slice(0, 3)
      .map((item, index) => ({ ref: `S${index + 1}`, ...item }));
  }

  /** Links an incident to its error signatures so future incidents can find it. */
  async linkIncident(
    projectId: string,
    fingerprints: string[],
    incident: { id: string; title: string; startedAt: Date },
  ): Promise<void> {
    if (fingerprints.length === 0) return;
    await this.signatures.updateMany(
      {
        projectId,
        fingerprint: { $in: fingerprints },
        'incidents.incidentId': { $ne: incident.id },
      },
      {
        $push: {
          incidents: {
            $each: [
              {
                incidentId: incident.id,
                title: incident.title,
                occurredAt: incident.startedAt,
                resolvedAt: null,
                resolution: null,
              },
            ],
            $slice: -20,
          },
        },
      },
    );
  }

  /** Stores the resolution on the incident's signatures (kept for future similarity matches). */
  async recordResolution(
    projectId: string,
    incidentId: string,
    resolution: string | null,
    resolvedAt: Date,
  ): Promise<void> {
    await this.signatures.updateMany(
      { projectId, 'incidents.incidentId': incidentId },
      {
        $set: {
          'incidents.$[i].resolvedAt': resolvedAt,
          'incidents.$[i].resolution': resolution,
        },
      },
      { arrayFilters: [{ 'i.incidentId': incidentId }] },
    );
  }
}
