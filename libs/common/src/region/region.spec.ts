import { ConfigService } from '@nestjs/config';
import { regionNotice, regionVerdict } from './region';
import { RegionGate, VisitorRequest } from './region.gate';

describe('regionVerdict', () => {
  it.each([
    ['IN', true, 'allowed'],
    ['us', true, 'allowed'],
    ['DE', false, 'paid_only'],
    ['GB', false, 'paid_only'],
    ['CH', false, 'paid_only'],
    ['NO', false, 'paid_only'],
    ['CN', false, 'unavailable'],
    ['RU', false, 'unavailable'],
    ['XX', false, 'unknown'],
    ['T1', false, 'unknown'],
    ['', false, 'unknown'],
    [null, false, 'unknown'],
    [undefined, false, 'unknown'],
  ])('%s: live %s (%s)', (country, live, reason) => {
    const verdict = regionVerdict(country);
    expect(verdict).toMatchObject({ live, reason });
    // Whoever has no AI is told why, and nobody else is.
    expect(regionNotice(verdict) === null).toBe(live);
  });
});

describe('RegionGate', () => {
  const gate = (setting: boolean | undefined): RegionGate =>
    new RegionGate({ get: () => setting } as unknown as ConfigService);

  it('blocks a request without a vouched country', () => {
    const verdict = gate(undefined).forRequest({} as VisitorRequest);
    expect(verdict.live).toBe(false);
    expect(() => gate(true).require(verdict)).toThrow('couldn’t tell');
  });

  it('opens for everyone only when switched off explicitly', () => {
    expect(gate(true).verdict('DE').live).toBe(false);
    expect(gate(false).verdict('DE').live).toBe(true);
    expect(gate(false).verdict(null).live).toBe(true);
  });
});
