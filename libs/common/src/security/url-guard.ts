import { lookup } from 'dns/promises';
import { BlockList, isIP } from 'net';

/** Why a URL was rejected, suitable for showing to the user. */
export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

/** Networks a user-supplied URL must never reach (RFC 6890 special-purpose ranges). */
const BLOCKED = new BlockList();
for (const [network, prefix] of [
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
] as const)
  BLOCKED.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  // Loopback, unspecified and the deprecated IPv4-compatible range.
  ['::', 96],
  // NAT64 and 6to4 embed an IPv4 address, so they could tunnel to a private one.
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const)
  BLOCKED.addSubnet(network, prefix, 'ipv6');

/** Dotted form of an IPv4-mapped IPv6 address (`::ffff:7f00:1` → `127.0.0.1`), else null. */
function mappedIpv4(ip: string): string | null {
  // The URL parser gives the canonical compressed form for every spelling.
  const canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  const match = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
  if (!match) return null;
  const high = parseInt(match[1], 16);
  const low = parseInt(match[2], 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

/**
 * True for loopback, private, link-local (incl. cloud metadata), CGNAT and
 * multicast addresses, in any notation. Anything that is not an IP is treated
 * as private, so a parsing surprise fails closed.
 */
export function isPrivateAddress(address: string): boolean {
  const ip = address.split('%')[0];
  const family = isIP(ip);
  if (family === 4) return BLOCKED.check(ip, 'ipv4');
  if (family !== 6) return true;
  const mapped = mappedIpv4(ip);
  return mapped ? BLOCKED.check(mapped, 'ipv4') : BLOCKED.check(ip, 'ipv6');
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
 * connect time, which also covers DNS rebinding. Pass it as the `lookup` option
 * of axios. Node skips DNS for literal IPs, so pair it with
 * {@link assertPublicRedirect} wherever redirects are followed.
 */
export function createSafeLookup(allowPrivate: boolean) {
  return async (
    hostname: string,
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

/**
 * `beforeRedirect` hook for axios: refuses a redirect to a literal private IP,
 * which never goes through the DNS lookup above.
 */
export function assertPublicRedirect(options: { hostname?: string }): void {
  const host = (options.hostname ?? '').replace(/^\[|\]$/g, '');
  if (isIP(host) && isPrivateAddress(host)) {
    throw new UnsafeUrlError('Redirect to a private address was blocked');
  }
}
