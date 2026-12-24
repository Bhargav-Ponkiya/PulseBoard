import {
  assertPublicHttpUrl,
  assertPublicRedirect,
  isPrivateAddress,
} from './url-guard';

describe('SSRF guard', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '0:0:0:0:0:ffff:a9fe:a9fe',
    '64:ff9b::7f00:1',
    'fd00::1',
    'fe80::1',
    'fe90::1',
    'fe80::1%eth0',
    'not-an-ip',
  ])('treats %s as private', (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it.each([
    '1.1.1.1',
    '172.32.0.1',
    '100.128.0.1',
    '2606:4700:4700::1111',
    '::ffff:8.8.8.8',
  ])('treats %s as public', (ip) => {
    expect(isPrivateAddress(ip)).toBe(false);
  });

  it.each([
    'ftp://1.1.1.1/',
    'http://user:pw@1.1.1.1/',
    'http://127.1/',
    'http://2130706433/',
    'http://[::ffff:169.254.169.254]/',
    'nonsense',
  ])('rejects %s', async (url) => {
    await expect(assertPublicHttpUrl(url)).rejects.toThrow();
  });

  it('accepts a public address', async () => {
    await expect(
      assertPublicHttpUrl('https://1.1.1.1/'),
    ).resolves.toBeDefined();
  });

  it('blocks redirects to literal private addresses only', () => {
    expect(() =>
      assertPublicRedirect({ hostname: '169.254.169.254' }),
    ).toThrow();
    expect(() => assertPublicRedirect({ hostname: '[::1]' })).toThrow();
    expect(() =>
      assertPublicRedirect({ hostname: 'example.com' }),
    ).not.toThrow();
  });
});
