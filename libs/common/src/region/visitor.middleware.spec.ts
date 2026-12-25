import { Response } from 'express';
import { VisitorRequest } from './region.gate';
import { visitorMiddleware } from './visitor.middleware';

const SECRET = 'a-shared-proxy-secret';

function after(headers: Record<string, string>): VisitorRequest {
  const req = { ip: '10.0.0.1', headers } as unknown as VisitorRequest;
  const next = jest.fn();
  visitorMiddleware(SECRET)(req, {} as Response, next);
  expect(next).toHaveBeenCalledTimes(1);
  expect(req.headers['x-proxy-secret']).toBeUndefined();
  return req;
}

const ipAfter = (headers: Record<string, string>): string | undefined =>
  after(headers).ip;

describe('visitorMiddleware', () => {
  it('uses the visitor address when the proxy proves itself', () => {
    expect(
      ipAfter({ 'x-visitor-ip': '203.0.113.9', 'x-proxy-secret': SECRET }),
    ).toBe('203.0.113.9');
  });

  it.each([
    ['no secret', { 'x-visitor-ip': '203.0.113.9' }],
    [
      'a wrong secret',
      { 'x-visitor-ip': '203.0.113.9', 'x-proxy-secret': 'guess' },
    ],
    [
      'something that is not an IP',
      { 'x-visitor-ip': 'x:y', 'x-proxy-secret': SECRET },
    ],
  ])('ignores the header with %s', (_name, headers) => {
    expect(ipAfter(headers as Record<string, string>)).toBe('10.0.0.1');
  });

  it('ignores the header when no secret is configured', () => {
    const req = {
      ip: '10.0.0.1',
      headers: { 'x-visitor-ip': '203.0.113.9', 'x-proxy-secret': '' },
    } as unknown as VisitorRequest;
    visitorMiddleware(undefined)(req, {} as Response, jest.fn());
    expect(req.ip).toBe('10.0.0.1');
    expect(req.visitorCountry).toBeNull();
  });

  it.each([
    ['a proven country', { 'x-visitor-country': 'in' }, SECRET, 'IN'],
    ['a wrong secret', { 'x-visitor-country': 'IN' }, 'guess', null],
    ['a malformed country', { 'x-visitor-country': 'India' }, SECRET, null],
    ['no country', {}, SECRET, null],
    [
      'only the header Vercel sets',
      { 'x-vercel-ip-country': 'IN' },
      SECRET,
      null,
    ],
  ])('reads the country from %s', (_name, headers, proof, expected) => {
    const req = after({
      ...(headers as Record<string, string>),
      'x-proxy-secret': proof,
    });
    expect(req.visitorCountry).toBe(expected);
  });

  it('ignores a country sent without proof', () => {
    expect(after({ 'x-visitor-country': 'IN' }).visitorCountry).toBeNull();
  });
});
