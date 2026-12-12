export { DatabaseModule } from './database.module';
export * from './entities';
export * from './schemas';
export { MIGRATIONS } from './migrations';
export {
  ensureSignatureVectorIndex,
  findSimilarSignatures,
  isVectorIndexAvailable,
} from './signatures/signature-search';
export type {
  SimilarSignature,
  SimilaritySearchResult,
} from './signatures/signature-search';
export { runMigrations } from './run-migrations';
