# Working on PulseBoard

Read [README.md](README.md) for the architecture and [DEPLOYMENT.md](DEPLOYMENT.md) for configuration.

## Rules

1. Read configuration through `ConfigService`, and add every variable to `libs/config/src/env.ts`. Only standalone scripts, tests and `data-source.ts` read `process.env`.
2. Validate HTTP input with class-validator DTOs. Unknown fields are rejected globally.
3. Validate events with the zod schemas in `libs/contracts`. Publish only through `EventPublisher`; consume only through `MessageProcessor`.
4. Message handlers must be idempotent. Assume every message can arrive twice and out of order.
5. Check project ownership with `ProjectAccessService` on every project route. A stranger gets a 404.
6. Change the schema with a migration. `synchronize` stays off.
7. No `any`, no floating promises. Lint allows zero warnings.
8. Every service method has a one-line doc comment.
9. Never log or return a secret, or send internal error text to a client.
10. Every model call goes through `AiService` with the region verdict of the person it is for: `RegionGate.forRequest` in a request, `AiRegionService` in background work. Changing the demo's error or commit means renewing its saved report and vectors (a unit test fails until then).
11. An MCP tool is read-only, takes its project from the token (never from an argument), and returns recorded text only through `quotedResult`.
12. After a change to the ranking or the report prompt, run `npm run benchmark`. Never tune on a held-out case: if one taught you something, move it to the tuning set and write a new one. A changed prompt needs new AI reports (`npm run benchmark:ai`), then `npm run benchmark -- --write`.
13. UUID primary keys, and `async`/`await` throughout.

## Layout

| Path | Contents |
|---|---|
| `apps/` | Four services, plus `runtime`, which starts all of them in one process |
| `libs/common` | Bootstrap, errors, rate limits, security, alert gate |
| `libs/contracts` | Event schemas and error fingerprints |
| `libs/rabbitmq` | Topology, publisher, retry and dead-letter handling, self-monitoring |
| `libs/ai` | Model chain, daily limits, report prompt, embeddings |
| `libs/database` | Entities, migrations, Mongo schemas |
| `benchmark/` | Scripted incidents, the accuracy measurement and the saved AI reports |
| `test/` | Integration suite and the backend for browser tests |
| `frontend/` | Next.js dashboard and Playwright tests |

## Before finishing

```bash
npm run format:check && npm run lint && npm run typecheck && npm test
npm run build:runtime && npm run test:integration
npm run lint --prefix frontend && npm run typecheck --prefix frontend
npm run test:e2e --prefix frontend
```
