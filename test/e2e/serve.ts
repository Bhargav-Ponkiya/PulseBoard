import { resetInfrastructure, Runtime } from '../integration/harness';

/**
 * Backend for the Playwright suite: clean datastores, the demo workspace
 * seeded, and the model mocked. Runs until Playwright stops it.
 */
async function main(): Promise<void> {
  await resetInfrastructure();
  const runtime = new Runtime({
    DEMO_ENABLED: 'true',
    FRONTEND_URL: process.env.E2E_SITE_URL ?? 'http://localhost:3100',
  });
  const stop = (): void => {
    void runtime.stop().then(() => process.exit(0));
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  const ms = await runtime.start();
  console.log(`backend ready in ${ms} ms`);
  setInterval(() => undefined, 60_000);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
