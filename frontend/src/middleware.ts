import { NextResponse, type NextRequest } from 'next/server';

export const config = { matcher: '/api/:path*' };

/**
 * Tells the API which visitor a proxied request belongs to, so rate limits
 * apply per visitor. Vercel sets x-forwarded-for itself and overwrites
 * whatever the browser sent.
 */
export function middleware(request: NextRequest): NextResponse {
  const headers = new Headers(request.headers);
  headers.delete('x-visitor-ip');
  headers.delete('x-proxy-secret');
  const secret = process.env.PROXY_SECRET;
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim();
  if (secret && ip) {
    headers.set('x-visitor-ip', ip);
    headers.set('x-proxy-secret', secret);
  }
  return NextResponse.next({ request: { headers } });
}
