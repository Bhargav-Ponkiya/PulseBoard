import { defineConfig, devices } from '@playwright/test';

const site = 'http://localhost:3100';
const api = 'http://127.0.0.1:3205';

/**
 * Runs the production build of the site against the real backend with only the
 * AI model mocked. Needs the Docker infrastructure and `npm run build:runtime`.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  // Vercel sets this header in production; it overwrites whatever a browser sends.
  use: { extraHTTPHeaders: { 'x-vercel-ip-country': 'IN' }, baseURL: site, trace: 'retain-on-failure', reducedMotion: 'reduce' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm run e2e:backend',
      cwd: '..',
      url: `${api}/health`,
      timeout: 120_000,
      env: { E2E_SITE_URL: site },
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    },
    {
      command: 'npx next build && npx next start -p 3100',
      url: site,
      timeout: 240_000,
      env: { PROXY_SECRET: 'integration-test-proxy-secret', API_PROXY_TARGET: api },
    },
  ],
});
