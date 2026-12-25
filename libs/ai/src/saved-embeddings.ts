import { hashEmbedding } from './hash-embedding';
import vectors from './saved-embeddings.data.json';

export const EMBEDDING_DIMENSIONS = 768;
export const MOCK_EMBEDDING_MODEL = 'mock-hash-v1';

const saved: { model: string; vectors: Record<string, number[]> } = vectors;

/**
 * Vector of one of the demo's fixed error texts, computed once by the live
 * pipeline and kept in the repository. The demo therefore finds similar incidents for every visitor
 * without calling a model. Null for other texts or another embedding model.
 */
export function savedEmbedding(text: string, model: string): number[] | null {
  if (model === MOCK_EMBEDDING_MODEL)
    return hashEmbedding(text, EMBEDDING_DIMENSIONS);
  return model === saved.model ? (saved.vectors[text] ?? null) : null;
}
