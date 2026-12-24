import { expect, test } from '@playwright/test';

const body = { email: 'nobody@example.test', password: 'wrong-password-1' };

test('limits count visitors, not the website proxy, and cannot be spoofed', async ({ request }) => {
  const viaSite = async (ip: string): Promise<number> =>
    (await request.post('/api/auth/login', { headers: { 'X-Forwarded-For': ip }, data: body })).status();

  let last = 0;
  for (let i = 0; i < 40 && last !== 429; i += 1) last = await viaSite('203.0.113.1');
  expect(last, 'the first visitor is limited').toBe(429);
  expect(await viaSite('203.0.113.2'), 'the next visitor is not').toBe(401);

  // Straight to the API, claiming another address without the proxy's secret.
  const direct = async (n: number): Promise<number> =>
    (await request.post('http://127.0.0.1:3205/auth/login', { headers: { 'X-Visitor-IP': `198.51.100.${n}`, 'X-Proxy-Secret': 'guess' }, data: body })).status();
  last = 0;
  for (let i = 1; i <= 40 && last !== 429; i += 1) last = await direct(i);
  expect(last, 'a forged address does not reset the limit').toBe(429);
});
