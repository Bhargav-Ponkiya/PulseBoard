import { Model } from 'mongoose';
import { AiRegionService, AiService } from '@app/ai';
import { RateLimiter, RegionGate, regionVerdict } from '@app/common';
import { ErrorSignature } from '@app/database';
import { SimilarErrorsService } from './similar-errors.service';

const row = {
  fingerprint: 'f1',
  service: 'orders',
  normalizedMessage: 'Order write failed: pool exhausted',
  sampleMessage: 'Order write failed: pool exhausted',
  embeddingModel: null,
  occurrences: 6,
  firstSeen: new Date(),
  lastSeen: new Date(),
  incidents: [],
};

/** A service whose model call is recorded and returns nothing. */
function setup(ownerCountry: string | null, budget = true) {
  const embedErrorText = jest.fn().mockResolvedValue(null);
  const query = {
    sort: () => query,
    limit: () => query,
    lean: () => Promise.resolve([row]),
  };
  const service = new SimilarErrorsService(
    { find: () => query } as unknown as Model<ErrorSignature>,
    { embedErrorText, embeddingModel: 'm' } as unknown as AiService,
    {
      forProject: () => Promise.resolve(regionVerdict(ownerCountry)),
    } as unknown as AiRegionService,
    { verdict: regionVerdict } as unknown as RegionGate,
    {
      hit: () => Promise.resolve({ allowed: budget }),
    } as unknown as RateLimiter,
  );
  const find = (caller: string | null = null, isDemo = false) =>
    service.find(
      {
        projectId: 'p',
        user: { id: 'u', email: 'e', name: 'n', isDemo },
      },
      'order pool exhausted now',
      5,
      caller,
    );
  return { embedErrorText, find };
}

describe('SimilarErrorsService region rule', () => {
  it.each([
    ['restricted owner', 'DE', null, 'EEA, UK or Switzerland'],
    ['unknown owner', null, null, 'couldn’t tell your country'],
    ['caller known to be restricted', 'IN', 'FR', 'EEA, UK or Switzerland'],
    ['allowed caller, restricted owner', 'DE', 'IN', 'EEA, UK or Switzerland'],
  ])('calls no model for a(n) %s', async (_name, owner, caller, why) => {
    const { embedErrorText, find } = setup(owner);
    const result = await find(caller);
    expect(embedErrorText).not.toHaveBeenCalled();
    expect(result).toMatchObject({ matchedBy: 'words' });
    expect(result.notice).toContain(why);
    expect(result.matches[0].message).toBe(row.sampleMessage);
  });

  it('calls no model for the demo or once the daily budget is used', async () => {
    const demo = setup('IN');
    expect((await demo.find(null, true)).notice).toContain('demo');
    const spent = setup('IN', false);
    expect((await spent.find()).notice).toContain('today');
    expect(demo.embedErrorText).not.toHaveBeenCalled();
    expect(spent.embedErrorText).not.toHaveBeenCalled();
  });

  it('asks the model for an allowed owner, and falls back to words if it fails', async () => {
    const { embedErrorText, find } = setup('IN');
    const result = await find();
    expect(embedErrorText).toHaveBeenCalledTimes(1);
    expect(result.matchedBy).toBe('words');
    expect(result.matches).toHaveLength(1);
  });
});
