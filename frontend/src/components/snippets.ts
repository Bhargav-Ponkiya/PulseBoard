import { STREAM_BASE } from '@/lib/api';

/** Public ingestion endpoint (the gateway forwards /ingest/* to the ingestor). */
export const INGEST_URL = `${STREAM_BASE}/ingest`;

/** Connects Claude Code to the public sample project; needs no token. */
export const MCP_DEMO_COMMAND = `claude mcp add --transport http pulseboard-demo ${STREAM_BASE}/mcp/demo`;

/** Connects Claude Code to one project. The quotes work in bash, zsh, PowerShell and cmd. */
export function mcpCommand(token: string): string {
  return `claude mcp add --transport http pulseboard ${STREAM_BASE}/mcp --header "Authorization: Bearer ${token}"`;
}

export function curlSnippet(apiKey: string): string {
  return `curl -X POST ${INGEST_URL}/logs \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${apiKey}" \\
  -d '{
    "logs": [{
      "service": "checkout-api",
      "level": "error",
      "message": "TypeError: Cannot read properties of undefined (reading \\"price\\")",
      "metadata": { "stack": "at computeTotals (src/cart/totals.ts:48:31)" }
    }]
  }'`;
}

export function nodeSnippet(apiKey: string): string {
  return `// Node 18+ (built-in fetch). Batch up to 100 lines per request.
const PULSEBOARD_URL = '${INGEST_URL}/logs';
const PULSEBOARD_KEY = process.env.PULSEBOARD_API_KEY; // ${apiKey.slice(0, 12)}…

export async function sendLogs(logs) {
  const res = await fetch(PULSEBOARD_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': PULSEBOARD_KEY },
    body: JSON.stringify({ logs }),
  });
  if (!res.ok) console.warn('PulseBoard ingest failed', res.status);
}

// Report uncaught errors with their stack, so incidents can point at files.
process.on('uncaughtException', (err) => {
  void sendLogs([{ service: 'checkout-api', level: 'fatal', message: err.message, metadata: { stack: err.stack } }]);
});`;
}

export function commitsSnippet(apiKey: string): string {
  return `# Optional: send commits from CI when you don't use the GitHub webhook
curl -X POST ${INGEST_URL}/commits \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${apiKey}" \\
  -d '{ "commits": [{ "sha": "'$GIT_SHA'", "message": "fix: ...", "author": "you", "committedAt": "'$(date -u +%FT%TZ)'" }] }'`;
}
