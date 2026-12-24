/**
 * The browser talks to the API through this app's own origin (/api/*), so the
 * refresh-token cookie is first-party. API_PROXY_TARGET is the gateway's URL,
 * read at build time on Vercel.
 */
if (process.env.VERCEL && !process.env.API_PROXY_TARGET) {
  // Fail the build, so the previous deployment stays live instead of a site with no API.
  throw new Error('Set API_PROXY_TARGET to the URL of the Render service in the Vercel project settings.');
}
const apiTarget = (process.env.API_PROXY_TARGET || 'http://localhost:3001').replace(/\/$/, '');

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiTarget}/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
