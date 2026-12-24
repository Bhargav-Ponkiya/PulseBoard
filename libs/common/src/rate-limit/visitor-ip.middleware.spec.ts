import { Request, Response } from 'express';
import { visitorIpMiddleware } from './visitor-ip.middleware';

const SECRET = 'a-shared-proxy-secret';

function ipAfter(
  headers: Record<string, string>,
  secret: string | undefined = SECRET,
): string | undefined {
  const req = { ip: '10.0.0.1', headers } as unknown as Request;
  const next = jest.fn();
  visitorIpMiddleware(secret)(req, {} as Response, next);
  expect(next).toHaveBeenCalledTimes(1);
  expect(req.headers['x-proxy-secret']).toBeUndefined();
  return req.ip;
}

describe('visitorIpMiddleware', () => {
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
    } as unknown as Request;
    visitorIpMiddleware(undefined)(req, {} as Response, jest.fn());
    expect(req.ip).toBe('10.0.0.1');
  });
});
