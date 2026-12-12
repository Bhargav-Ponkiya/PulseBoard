import { lookup } from 'dns/promises';
import { isIP } from 'net';

/** Why a URL was rejected, suitable for showing to the user. */
export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

function ipv4ToInt(ip: string): number {
  return (
    ip.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0
  );
}

const PRIVATE_V4: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

/** True for loopback, private, link-local (incl. cloud metadata), CGNAT and multicast ranges. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const value = ipv4ToInt(ip);
    return PRIVATE_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (value & mask) === (ipv4ToInt(base) & mask);
    });
  }
  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) return isPrivateAddress(lower.slice(7));
  return (
    lower === '::' ||
    lower === '::1' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80') ||
    lower.startsWith('ff')
  );
}

/**
 * Validates that a user-supplied URL is http(s) and does not point at a private
 * network (SSRF guard). Resolves DNS so `localhost`-style names are caught too.
 */
export async function assertPublicHttpUrl(
  rawUrl: string,
  allowPrivate = false,
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new UnsafeUrlError('Not a valid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UnsafeUrlError('Only http and https URLs are allowed');
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError('URLs with embedded credentials are not allowed');
  }
  if (allowPrivate) return url;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host)
    ? [host]
    : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (addresses.length === 0) {
    throw new UnsafeUrlError(`Could not resolve ${host}`);
  }
  if (addresses.some(isPrivateAddress)) {
    throw new UnsafeUrlError(
      'URLs that point to private or internal networks are not allowed',
    );
  }
  return url;
}

/**
 * DNS lookup for outbound HTTP clients that refuses private addresses at
 * connect time, which also covers redirects and DNS rebinding. Pass it as the
 * `lookup` option of axios.
 */
export function createSafeLookup(allowPrivate: boolean) {
  return async (
    hostname: string,
    _options: object,
  ): Promise<[Array<{ address: string; family: 4 | 6 }>]> => {
    const addresses = await lookup(hostname, { all: true });
    if (!allowPrivate && addresses.some((a) => isPrivateAddress(a.address))) {
      throw new UnsafeUrlError(`${hostname} resolves to a private address`);
    }
    return [
      addresses.map((a) => ({
        address: a.address,
        family: a.family === 6 ? 6 : 4,
      })),
    ];
  };
}
