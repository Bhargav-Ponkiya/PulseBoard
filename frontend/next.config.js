/**
 * The browser talks to the API through this app's own origin (/api/*), so the
 * refresh-token cookie is first-party. API_PROXY_TARGET is the gateway's URL,
 * read at build time on Vercel.
 */
const apiTarget = (process.env.API_PROXY_TARGET || 'http://localhost:3005').replace(/\/$/, '');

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
