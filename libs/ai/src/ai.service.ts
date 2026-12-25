import {
  createGoogleGenerativeAI,
  GoogleGenerativeAIProvider,
} from '@ai-sdk/google';
import { createGroq, GroqProvider } from '@ai-sdk/groq';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { embed, generateText, LanguageModel, Output } from 'ai';
import Redis from 'ioredis';
import { REDIS_CLIENT, regionNotice, RegionVerdict } from '@app/common';
import { hashEmbedding } from './hash-embedding';
import {
  buildMockRca,
  buildRcaPrompt,
  RCA_SYSTEM_PROMPT,
  RcaInput,
  RcaReportOutput,
  rcaReportSchema,
  sanitizeRca,
} from './rca-prompt';
import { EMBEDDING_DIMENSIONS, MOCK_EMBEDDING_MODEL } from './saved-embeddings';

export type RcaResult =
  | {
      status: 'ready';
      report: RcaReportOutput;
      /** The same report before invented references were removed; the benchmark counts them. */
      unchecked: RcaReportOutput;
      model: string;
      latencyMs: number;
      attempts: string[];
    }
  | { status: 'failed'; error: string; attempts: string[] }
  | { status: 'skipped'; reason: string };

export interface EmbeddingResult {
  vector: number[];
  model: string;
}

type CapKind = 'rca' | 'rca-demo' | 'embed';

/**
 * Single entry point for every model call. Guarantees, regardless of caller:
 * - no call for someone in a country where the free tier may not be used: every
 *   method needs the region verdict of the person it works for;
 * - a hard timeout per call and a fallback chain of models;
 * - a daily cap per kind of call (stored in Redis), so the free Gemini quota
 *   cannot be exhausted by the public demo;
 * - no throw: failures come back as values the caller can show ("retry").
 */
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly google: GoogleGenerativeAIProvider | null;
  private readonly groq: GroqProvider | null;
  private readonly mock: boolean;

  constructor(
    private readonly config: ConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {
    this.mock = config.get<string>('AI_PROVIDER') === 'mock';
    const geminiKey = config.get<string>('GEMINI_API_KEY');
    const groqKey = config.get<string>('GROQ_API_KEY');
    this.google = geminiKey
      ? createGoogleGenerativeAI({ apiKey: geminiKey })
      : null;
    this.groq = groqKey ? createGroq({ apiKey: groqKey }) : null;
  }

  /** Name of the embedding model whose vectors are currently comparable. */
  get embeddingModel(): string {
    return this.mock
      ? MOCK_EMBEDDING_MODEL
      : this.config.get<string>('GEMINI_EMBEDDING_MODEL', 'gemini-embedding-2');
  }

  /** True when root-cause reports can be generated at all. */
  get rcaAvailable(): boolean {
    return this.mock || this.google !== null || this.groq !== null;
  }

  /** Embeds an error message into a 768-dimension vector, or returns null (region, no key, cap reached, or error). */
  async embedErrorText(
    text: string,
    region: RegionVerdict,
  ): Promise<EmbeddingResult | null> {
    if (!region.live) return null;
    const input = text.slice(0, 2000);
    if (this.mock) {
      return {
        vector: hashEmbedding(input, EMBEDDING_DIMENSIONS),
        model: MOCK_EMBEDDING_MODEL,
      };
    }
    if (!this.google) return null;
    if (!(await this.takeFromCap('embed'))) {
      this.logger.warn('Daily embedding cap reached; skipping embedding');
      return null;
    }
    const modelId = this.embeddingModel;
    const usesPromptPrefix = modelId.includes('embedding-2');
    try {
      const { embedding } = await embed({
        model: this.google.embeddingModel(modelId),
        // gemini-embedding-2 takes the task as a text prefix instead of task_type.
        value: usesPromptPrefix ? `title: none | text: ${input}` : input,
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(this.timeoutMs()),
        providerOptions: {
          google: usesPromptPrefix
            ? { outputDimensionality: EMBEDDING_DIMENSIONS }
            : {
                outputDimensionality: EMBEDDING_DIMENSIONS,
                taskType: 'SEMANTIC_SIMILARITY',
              },
        },
      });
      return { vector: normalize(embedding), model: modelId };
    } catch (error) {
      this.logger.warn(`Embedding failed with ${modelId}: ${describe(error)}`);
      return null;
    }
  }

  /** Generates a grounded root-cause report, trying each configured model in turn. */
  async generateRca(
    input: RcaInput,
    options: { demo: boolean; region: RegionVerdict },
  ): Promise<RcaResult> {
    if (!options.region.live) {
      return {
        status: 'skipped',
        reason: `${regionNotice(options.region) ?? 'AI is off.'} The evidence below is complete.`,
      };
    }
    if (this.mock) {
      return {
        status: 'ready',
        report: buildMockRca(input),
        unchecked: buildMockRca(input),
        model: 'mock',
        latencyMs: 0,
        attempts: ['mock'],
      };
    }
    if (!this.rcaAvailable) {
      return {
        status: 'skipped',
        reason: 'AI is not configured (GEMINI_API_KEY is empty).',
      };
    }
    if (!(await this.takeFromCap(options.demo ? 'rca-demo' : 'rca'))) {
      return {
        status: 'skipped',
        reason: options.demo
          ? 'The demo has used today’s AI budget. Evidence is still shown; the AI summary resumes tomorrow.'
          : 'Daily AI report limit reached. Evidence is still shown; retry tomorrow or raise AI_RCA_DAILY_LIMIT.',
      };
    }

    const prompt = buildRcaPrompt(input);
    const attempts: string[] = [];
    for (const { id, model } of this.rcaModels()) {
      attempts.push(id);
      const started = Date.now();
      try {
        const result = await generateText({
          model,
          system: RCA_SYSTEM_PROMPT,
          prompt,
          output: Output.object({
            schema: rcaReportSchema,
            name: 'incident_rca',
          }),
          temperature: 0.2,
          maxOutputTokens: 1500,
          maxRetries: 1,
          // Reasoning models think inside the output limit; keep that short.
          ...(id.includes('gpt-oss')
            ? { providerOptions: { groq: { reasoningEffort: 'low' } } }
            : {}),
          timeout: this.timeoutMs(),
        });
        return {
          status: 'ready',
          report: sanitizeRca(result.output, input),
          unchecked: result.output,
          model: id,
          latencyMs: Date.now() - started,
          attempts,
        };
      } catch (error) {
        this.logger.warn(
          `RCA with ${id} failed after ${Date.now() - started}ms: ${describe(error)}`,
        );
      }
    }
    return {
      status: 'failed',
      error:
        'AI summary unavailable. The evidence below is complete; retry in a minute.',
      attempts,
    };
  }

  /** Remaining calls today per kind, for the status page. */
  async usageToday(): Promise<
    Record<CapKind, { used: number; limit: number }>
  > {
    const kinds: CapKind[] = ['rca', 'rca-demo', 'embed'];
    const values = await this.redis.mget(...kinds.map((k) => this.capKey(k)));
    return Object.fromEntries(
      kinds.map((kind, i) => [
        kind,
        { used: Number(values[i] ?? 0), limit: this.capLimit(kind) },
      ]),
    ) as Record<CapKind, { used: number; limit: number }>;
  }

  private rcaModels(): Array<{ id: string; model: LanguageModel }> {
    const models: Array<{ id: string; model: LanguageModel }> = [];
    if (this.google) {
      const ids = this.config
        .get<string>('GEMINI_RCA_MODELS', 'gemini-flash-lite-latest')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const id of ids) models.push({ id, model: this.google(id) });
    }
    if (this.groq) {
      const id = this.config.get<string>('GROQ_MODEL', 'openai/gpt-oss-120b');
      models.push({ id: `groq/${id}`, model: this.groq(id) });
    }
    return models;
  }

  private timeoutMs(): number {
    return this.config.get<number>('GEMINI_TIMEOUT_MS') ?? 25000;
  }

  private capKey(kind: CapKind): string {
    return `ai:cap:${kind}:${new Date().toISOString().slice(0, 10)}`;
  }

  private capLimit(kind: CapKind): number {
    const key =
      kind === 'rca'
        ? 'AI_RCA_DAILY_LIMIT'
        : kind === 'rca-demo'
          ? 'AI_DEMO_RCA_DAILY_LIMIT'
          : 'AI_EMBED_DAILY_LIMIT';
    return this.config.get<number>(key) ?? 0;
  }

  /** Atomically counts one call against today's cap; false when the cap is reached. */
  private async takeFromCap(kind: CapKind): Promise<boolean> {
    const limit = this.capLimit(kind);
    if (limit <= 0) return false;
    try {
      const key = this.capKey(kind);
      const results = await this.redis
        .multi()
        .incr(key)
        .expire(key, 172800)
        .exec();
      const count = Number(results?.[0]?.[1] ?? 0);
      return count <= limit;
    } catch (error) {
      // If Redis is down, fail closed for the demo and open for real projects.
      this.logger.warn(`AI cap check failed: ${describe(error)}`);
      return kind !== 'rca-demo';
    }
  }
}

function normalize(vector: number[]): number[] {
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vector.map((v) => v / norm);
}

function describe(error: unknown): string {
  return error instanceof Error
    ? `${error.name}: ${error.message}`.slice(0, 300)
    : String(error);
}
