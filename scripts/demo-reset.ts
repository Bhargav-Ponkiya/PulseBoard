/**
 * Wipes and reseeds the demo workspace of a running PulseBoard. Only the
 * project flagged as the demo is touched. Needs PUBLIC_API_URL and
 * INTERNAL_SECRET: `npm run demo:reset`.
 */
async function main(): Promise<void> {
  const url = process.env.PUBLIC_API_URL;
  const secret = process.env.INTERNAL_SECRET;
  if (!url || !secret)
    throw new Error('Set PUBLIC_API_URL and INTERNAL_SECRET first');
  const response = await fetch(new URL('/internal/demo/reset', url), {
    method: 'POST',
    headers: { 'X-Internal-Secret': secret },
    // Long enough for a sleeping free service to wake.
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) throw new Error(`Reset failed: HTTP ${response.status}`);
  console.log('Demo workspace reset');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
