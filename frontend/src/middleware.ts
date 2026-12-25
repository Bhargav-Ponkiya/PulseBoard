import { NextResponse, type NextRequest } from 'next/server';

export const config = { matcher: '/api/:path*' };

/**
 * Tells the API which visitor a proxied request belongs to, so rate limits
 * apply per visitor and AI stays off where its free plan may not be used.
 * Vercel sets x-forwarded-for and x-vercel-ip-country itself. The API trusts
 * what this sends only because of the shared secret.
 */
export function middleware(request: NextRequest): NextResponse {
  const headers = new Headers(request.headers);
  headers.delete('x-visitor-ip');
  headers.delete('x-visitor-country');
  headers.delete('x-proxy-secret');
  const secret = process.env.PROXY_SECRET;
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim();
  const country = request.headers.get('x-vercel-ip-country');
  if (secret) {
    headers.set('x-proxy-secret', secret);
    if (ip) headers.set('x-visitor-ip', ip);
    if (country) headers.set('x-visitor-country', country);
  }
  return NextResponse.next({ request: { headers } });
}
