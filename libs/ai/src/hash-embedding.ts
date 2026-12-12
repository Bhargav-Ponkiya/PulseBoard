import { createHash } from 'crypto';

/**
 * Deterministic bag-of-words embedding used only when AI_PROVIDER=mock, so
 * similarity search can be exercised in CI without a model. Vectors from this
 * function are tagged with the model name "mock-hash-v1" and are never compared
 * with real Gemini vectors.
 */
export function hashEmbedding(text: string, dimensions: number): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  const tokens = text
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length > 1);
  for (const token of tokens) {
    const digest = createHash('md5').update(token).digest();
    const index = digest.readUInt32BE(0) % dimensions;
    vector[index] += digest[4] % 2 === 0 ? 1 : -1;
  }
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vector.map((v) => v / norm);
}

/** Cosine similarity of two equal-length vectors (0 when either is empty). */
export function cosineSimilarity(a: number[], b: number[]): number {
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
