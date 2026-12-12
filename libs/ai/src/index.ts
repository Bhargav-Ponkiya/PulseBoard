export { AiModule } from './ai.module';
export { AiService, EMBEDDING_DIMENSIONS } from './ai.service';
export type { EmbeddingResult, RcaResult } from './ai.service';
export {
  buildMockRca,
  buildRcaPrompt,
  RCA_SYSTEM_PROMPT,
  rcaReportSchema,
  sanitizeRca,
} from './rca-prompt';
export type { RcaInput, RcaReportOutput } from './rca-prompt';
export { cosineSimilarity, hashEmbedding } from './hash-embedding';
