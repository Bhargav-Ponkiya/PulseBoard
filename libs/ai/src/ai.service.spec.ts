import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';
import { RegionGate, regionVerdict } from '@app/common';
import { AiRegionService } from './ai-region.service';
import { AiService } from './ai.service';
import { RcaInput } from './rca-prompt';

const config = {
  get: (key: string, fallback?: unknown) =>
    ({
      GEMINI_API_KEY: 'test',
      GROQ_API_KEY: 'test',
      AI_EMBED_DAILY_LIMIT: 10,
      AI_RCA_DAILY_LIMIT: 10,
      AI_DEMO_RCA_DAILY_LIMIT: 10,
    })[key] ?? fallback,
} as unknown as ConfigService;

const input: RcaInput = {
  incident: {
    title: 't',
    service: 's',
    source: 'error_rate',
    startedAt: '2026-01-01T00:00:00Z',
    errorCount: 5,
    signalSummary: 'x',
  },
  evidence: [],
  commits: [],
  similar: [],
};

describe('AiService region gate', () => {
  const multi = jest.fn(() => ({
    incr: () => ({
      expire: () => ({ exec: () => Promise.resolve([[null, 1]]) }),
    }),
  }));
  const ai = new AiService(config, { multi } as unknown as Redis);
  let network: jest.SpyInstance;

  beforeEach(() => {
    multi.mockClear();
    network = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() =>
        Promise.resolve(new Response('{}', { status: 400 })),
      );
  });
  afterEach(() => network.mockRestore());

  it.each(['DE', 'GB', 'CN', null])(
    'makes no model call and uses no quota for %s',
    async (country) => {
      const region = regionVerdict(country);
      expect(await ai.embedErrorText('boom', region)).toBeNull();
      const rca = await ai.generateRca(input, { demo: false, region });
      expect(rca).toMatchObject({
        status: 'skipped',
        reason: expect.stringContaining('AI is off') as string,
      });
      expect(network).not.toHaveBeenCalled();
      expect(multi).not.toHaveBeenCalled();
    },
  );

  it('calls the model for an allowed country', async () => {
    const region = regionVerdict('IN');
    await ai.embedErrorText('boom', region);
    expect(network).toHaveBeenCalledTimes(1);
    const rca = await ai.generateRca(input, { demo: false, region });
    expect(rca).toMatchObject({
      status: 'failed',
      attempts: ['gemini-flash-lite-latest', 'groq/openai/gpt-oss-120b'],
    });
  });
});

describe('AiRegionService', () => {
  const service = (
    project: unknown,
    run: string | null = null,
  ): AiRegionService =>
    new AiRegionService(
      new RegionGate(config),
      {
        getRepository: () => ({
          findOne: () =>
            project instanceof Error
              ? Promise.reject(project)
              : Promise.resolve(project),
        }),
      } as unknown as DataSource,
      { get: () => Promise.resolve(run) } as unknown as Redis,
    );
  const incident = { projectId: 'p', correlationId: 'run-1' };

  it('uses the owner’s country for a project', async () => {
    const owned = (country: string | null) =>
      service({ isDemo: false, user: { country } }).forProject('p');
    expect((await owned('IN')).live).toBe(true);
    expect((await owned('FR')).live).toBe(false);
    expect((await owned(null)).live).toBe(false);
  });

  it('uses the visitor who started the run for a demo incident', async () => {
    const demo = { isDemo: true, user: { country: 'IN' } };
    expect((await service(demo, 'US').forIncident(incident)).live).toBe(true);
    expect((await service(demo, 'DE').forIncident(incident)).live).toBe(false);
    expect((await service(demo, null).forIncident(incident)).live).toBe(false);
    expect((await service(demo, 'US').forProject('p')).live).toBe(false);
  });

  it('keeps AI off when the lookup fails or finds nothing', async () => {
    expect((await service(new Error('down')).forProject('p')).live).toBe(false);
    expect((await service(null).forProject('p')).live).toBe(false);
  });
});
