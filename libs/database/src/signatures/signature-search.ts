import { Logger } from '@nestjs/common';
import { Connection, Model } from 'mongoose';
import {
  EMBEDDING_DIMENSIONS,
  ERROR_SIGNATURE_COLLECTION,
  ERROR_SIGNATURE_VECTOR_INDEX,
  ErrorSignature,
} from '../schemas/error-signature.schema';

const logger = new Logger('SignatureSearch');

export interface SimilarSignature {
  fingerprint: string;
  service: string;
  sampleMessage: string;
  lastSeen: Date;
  similarity: number;
  incidents: ErrorSignature['incidents'];
}

export interface SimilaritySearchResult {
  method: 'exact_signature' | 'atlas_vector_search' | 'cosine_fallback';
  matches: SimilarSignature[];
}

interface SearchOptions {
  projectId: string;
  vector: number[];
  embeddingModel: string;
  excludeFingerprints?: string[];
  limit: number;
  minSimilarity: number;
  /** Only signatures already linked to at least one incident. */
  withIncidentsOnly?: boolean;
}

let vectorIndexAvailable: boolean | null = null;

/** Whether the last check found a queryable Atlas vector index (null = not checked yet). */
export function isVectorIndexAvailable(): boolean | null {
  return vectorIndexAvailable;
}

/**
 * Creates the Atlas Vector Search index on error_signatures if it is missing.
 * Works on Atlas and on the `mongodb-atlas-local` image; on a plain mongod (or
 * when the free tier's index limit is reached) it logs once and search falls
 * back to an in-process cosine scan.
 */
export async function ensureSignatureVectorIndex(
  connection: Connection,
): Promise<boolean> {
  try {
    const db = connection.db;
    if (!db) throw new Error('Mongo connection is not open');
    const existing = await db
      .listCollections({ name: ERROR_SIGNATURE_COLLECTION })
      .toArray();
    if (existing.length === 0)
      await db.createCollection(ERROR_SIGNATURE_COLLECTION);
    const collection = db.collection(ERROR_SIGNATURE_COLLECTION);
    const indexes = await collection
      .listSearchIndexes(ERROR_SIGNATURE_VECTOR_INDEX)
      .toArray();
    if (indexes.length === 0) {
      await collection.createSearchIndex({
        name: ERROR_SIGNATURE_VECTOR_INDEX,
        type: 'vectorSearch',
        definition: {
          fields: [
            {
              type: 'vector',
              path: 'embedding',
              numDimensions: EMBEDDING_DIMENSIONS,
              similarity: 'cosine',
            },
            { type: 'filter', path: 'projectId' },
            { type: 'filter', path: 'embeddingModel' },
          ],
        },
      });
      logger.log(
        `Created vector index ${ERROR_SIGNATURE_VECTOR_INDEX}; Atlas builds it in the background`,
      );
    }
    vectorIndexAvailable = true;
    return true;
  } catch (error) {
    vectorIndexAvailable = false;
    logger.warn(
      `Vector search index unavailable (${error instanceof Error ? error.message : error}); using cosine fallback`,
    );
    return false;
  }
}

/**
 * Finds the error signatures most similar to `vector` within one project.
 * Uses Atlas `$vectorSearch`; if that is unavailable or fails, scans the
 * project's signatures in process (fine at the scale of distinct errors per
 * project) and reports which method produced the result.
 */
export async function findSimilarSignatures(
  model: Model<ErrorSignature>,
  options: SearchOptions,
): Promise<SimilaritySearchResult> {
  const exclude = options.excludeFingerprints ?? [];
  if (vectorIndexAvailable !== false) {
    try {
      const rows = await model.aggregate<SimilarSignature>([
        {
          $vectorSearch: {
            index: ERROR_SIGNATURE_VECTOR_INDEX,
            path: 'embedding',
            queryVector: options.vector,
            numCandidates: Math.max(options.limit * 20, 100),
            limit: options.limit + exclude.length + 5,
            filter: {
              projectId: options.projectId,
              embeddingModel: options.embeddingModel,
            },
          },
        },
        {
          $project: {
            _id: 0,
            fingerprint: 1,
            service: 1,
            sampleMessage: 1,
            lastSeen: 1,
            incidents: 1,
            // Atlas returns (1 + cosine) / 2 for cosine indexes; convert back to cosine.
            similarity: {
              $subtract: [
                { $multiply: [{ $meta: 'vectorSearchScore' }, 2] },
                1,
              ],
            },
          },
        },
      ]);
      return {
        method: 'atlas_vector_search',
        matches: filterMatches(rows, exclude, options),
      };
    } catch (error) {
      logger.warn(
        `$vectorSearch failed (${error instanceof Error ? error.message : error}); using cosine fallback`,
      );
    }
  }

  const candidates = await model
    .find(
      {
        projectId: options.projectId,
        embeddingModel: options.embeddingModel,
        embedding: { $exists: true },
      },
      {
        fingerprint: 1,
        service: 1,
        sampleMessage: 1,
        lastSeen: 1,
        incidents: 1,
        embedding: 1,
      },
    )
    .sort({ lastSeen: -1 })
    .limit(1000)
    .lean();
  const scored: SimilarSignature[] = candidates.map((c) => ({
    fingerprint: c.fingerprint,
    service: c.service,
    sampleMessage: c.sampleMessage,
    lastSeen: c.lastSeen,
    incidents: c.incidents,
    similarity: cosine(options.vector, c.embedding ?? []),
  }));
  scored.sort((a, b) => b.similarity - a.similarity);
  return {
    method: 'cosine_fallback',
    matches: filterMatches(scored, exclude, options),
  };
}

function filterMatches(
  rows: SimilarSignature[],
  exclude: string[],
  options: SearchOptions,
): SimilarSignature[] {
  return rows
    .filter((r) => !exclude.includes(r.fingerprint))
    .filter((r) => r.similarity >= options.minSimilarity)
    .filter((r) => !options.withIncidentsOnly || r.incidents.length > 0)
    .slice(0, options.limit)
    .map((r) => ({ ...r, similarity: Math.round(r.similarity * 1000) / 1000 }));
}

function cosine(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na === 0 || nb === 0 ? 0 : dot / (Math.sqrt(na) * Math.sqrt(nb));
}
