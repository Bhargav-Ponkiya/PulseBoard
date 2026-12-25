# PulseBoard

**Open-source incident correlation: from error spike to root cause.**

When errors spike, PulseBoard opens one incident instead of an alert per error. It ranks the recent commits that could have caused it, finds similar past incidents, and writes a root-cause report that cites its evidence.

**[Open the live demo](https://pulseboard-bhargavp.vercel.app/)**. No sign-up: click **Simulate an incident** and watch it happen. The backend is on free hosting, so the first visit after a quiet spell takes about a minute to wake.

![An incident with its root-cause report, cited evidence and timeline](docs/incident.png)

## What it does

- **One incident, not fifty alerts.** The first error over the threshold opens an incident. Later ones are counted as suppressed duplicates.
- **The likely commit, or none.** Commits from the last 48 hours are ranked in code by what they changed: a line in the stack trace, a name in the error. If nothing links one to the errors, PulseBoard says "No likely culprit" instead of blaming the newest. [How often it is right](#how-often-is-it-right)
- **Similar past incidents.** Matched by error signature, then by meaning with MongoDB Atlas Vector Search. Resolved incidents keep their root cause, so the next match shows how it was fixed.
- **A report you can check.** Gemini gets only the collected evidence and must cite it (`E1`, `C1`) and state its confidence. If the model is down, the evidence is still there.
- **A normal incident workflow.** Open, acknowledged, resolved, with a timeline, notes, and Slack, Discord or webhook notifications.

- **Ask from your editor.** Claude Code can read incidents, similar errors and recent commits over MCP. See below.

PulseBoard is event-driven: incoming logs and pushes wake it. It has HTTP checks, but on hosting that sleeps they are not a substitute for uptime monitoring.

![The demo running a simulated incident](docs/dashboard.png)

## Ask Claude Code what broke

Try it on the sample shop, with no account:

```bash
claude mcp add --transport http pulseboard-demo https://pulseboard-snnn.onrender.com/mcp/demo
```

Open the [live demo](https://pulseboard-bhargavp.vercel.app/demo) first if the backend may be asleep. Then start Claude Code and ask "What broke in production?".

For your own project, create a token under **Settings > Ask from Claude Code** and run the command it shows. Other MCP clients work too: Streamable HTTP at `/mcp` with an `Authorization: Bearer` header.

| Tool | Returns |
|---|---|
| `list_incidents` | Incidents, newest first, with likely cause and report summary |
| `get_incident` | Evidence, ranked commits with reasons and diffs, report, timeline |
| `find_similar_errors` | Past errors like this one, and how their incidents were resolved |
| `recent_changes` | Commits in a period, with changed files |

- **One token, one project, read-only.** No tool takes a project argument; the project comes from the token. Only a hash is stored, and every request checks the database, so a revoked token fails on its next request.
- **Log text is untrusted.** An attacker who can make your app log a line could try to instruct your assistant. Recorded text is returned as JSON between markers with a random id, invisible characters are removed, and the result says not to follow anything inside. This lowers the risk; it can't remove it, so keep approving what your assistant does. [`quoted-data.ts`](apps/api-gateway/src/mcp/quoted-data.ts)
- **AI only where it is allowed.** An MCP client's country is unknown, so `find_similar_errors` follows the project owner's last sign-in. If that country is restricted or unknown, it compares words instead of meaning and says so. The demo never calls a model.

## How often is it right?

[42 scripted incidents](benchmark/cases) with a known cause: 28 caused by a commit (in 14 of them another commit looks more suspicious) and 14 that no commit caused. Each is surrounded by ten ordinary commits. 18 incidents are held out: they were written before the ranking was changed and never used to tune it, so their column is the one to believe.

```bash
npm ci && npm run benchmark   # reproduces everything below; no keys, database or AI call
```

<!-- benchmark:start (written by: npm run benchmark -- --write) -->

| Ranking, in code | Held out (18) | Same cases, old ranking | Tuning set (24) |
|---|---|---|---|
| Right commit first | **7 of 12** | 4 of 12 | 14 of 16 |
| Right commit in the top 3 | **7 of 12** | 5 of 12 | 15 of 16 |
| Innocent commit blamed when none was at fault | **0 of 6** | 6 of 6 | 0 of 8 |
| Wrong commit blamed when another was at fault | **0 of 12** | 8 of 12 | 0 of 16 |

| AI report (`gemini-flash-lite-latest`, 2026-12-25) | Held out | Tuning set |
|---|---|---|
| Named the right commit | **7 of 12** | 15 of 16 |
| Blamed an innocent commit when none was at fault | **0 of 6** | 0 of 8 |
| Blamed the wrong commit when another was at fault | **0 of 12** | 0 of 16 |

**Citations that are real:** 136 of 136 references (E1, C2) and 136 of 137 file names and commit hashes, over all 42 reports; 1 did not exist. Real means that it exists in the evidence, not that it proves the point.

**Without diffs**, when PulseBoard can't read the repository on GitHub, the ranking is worse. Held out: right commit first 5 of 12, innocent commit blamed 2 of 6, wrong commit blamed 1 of 12.

**Where the ranking fails.** In each of these it named nobody:

| Case | What happened | Why it was missed | AI report |
|---|---|---|---|
| H02 | Python module moved, one import left behind. The weekly task still imports the old path and only runs once a week. | The error writes the module as scoring.utils.dates, the commit as scoring/utils/dates.py. The ranking puts it first but does not see that they are the same. | Got it |
| H05 | Dropped index makes queries time out hours later. The customer index was used, and the evening load made it show. | A slow query does not say which index is missing, and the commit was seven hours old. | Missed too |
| H06 | Body limit lowered in configuration, blamed on the upload form. Photos are sent as JSON and exceed 100 kB. | The error was thrown inside a library, and the changed option is not named in it. | Missed too |
| H07 | Slow regular expression blocks the event loop. The expression backtracks for minutes on long addresses. | The stack trace shows the timer that gave up, not the code that was blocking. | Missed too |
| H08 | Written three days ago, merged just now. The branch was merged minutes before. Git keeps the time the commit was written. | Git keeps the time a commit was written, not when it was deployed. This one looks three days old, so it is not considered. | Missed too |
| H10 | Major upgrade of the HTTP library. Version 14 has no CommonJS default export. | The library name, got, is shorter than the four letters the ranking needs to treat a word as a match. | Missed too |
| T12 | Memory leak shipped the day before. The list of recent requests is never trimmed. The crash carries no trace of it. | The crash names no file, function or word from the commit, so there is nothing to match. | Missed too |
| T13 | A test-only commit repeats the words of the error. Links now expire before the email is read. | The commit changed a constant in another file. It shares a folder and one word with the error, which is too little to name it. | Got it |
| T15 | Rounding helper breaks payments far away. 19.99 * 100 is 1998.9999999999998. | The helper is not in the stack trace, because it returned a wrong value instead of failing. | Got it |

Cases starting with H are held out (H01 to H18).

<!-- benchmark:end -->

**What this doesn't show.** The incidents are scripted, and the same author wrote them and the ranking, so real incidents will be harder. The sample is small: read counts, not percentages. The AI wrote one report per incident; another run can differ. The reports are saved in [`ai-answers.json`](benchmark/ai-answers.json), and `npm run benchmark:ai -- --country=XX` asks the model again with your own free key.

## Connect your own service

Create a workspace and a project; you get an API key (shown once, stored hashed). Then:

```bash
curl -X POST "$PULSEBOARD_API/ingest/logs" \
  -H "X-API-Key: $PULSEBOARD_KEY" -H "Content-Type: application/json" \
  -d '{"logs":[{"level":"error","service":"checkout","message":"Payment failed: timeout","metadata":{"stack":"at pay (src/pay.ts:12:3)"}}]}'
```

For suspect commits, add the GitHub push webhook from the project's settings page. Deliveries are verified by signature.

## How it works

```mermaid
flowchart LR
  app[Your services] -- logs --> gw[API gateway]
  gh[GitHub] -- push webhook --> gw
  cc[Claude Code] -- MCP --> gw
  gw --> ing[Ingestor]
  poll[Poller] -- check results --> mq
  ing <--> mq{{RabbitMQ}}
  mq --> alert[Alert service]
  alert --> ai[Gemini]
  alert -. live events .-> redis[(Redis)]
  ing -. alert gate .-> redis
  redis -. SSE .-> gw
  gw --> web[Next.js dashboard]
  alert --> pg[(PostgreSQL)]
  ing --> mongo[(MongoDB Atlas)]
```

| Service | Job |
|---|---|
| `api-gateway` | Auth, REST API, live stream (SSE), MCP server, GitHub webhook, demo |
| `ingestor-service` | Accepts logs, groups errors into signatures, runs the alert gate |
| `alert-service` | Collects evidence, scores commits, finds similar incidents, writes the report, notifies |
| `poller-service` | Scheduled HTTP checks |

They are separate NestJS applications that pass events through RabbitMQ. On free hosting, `apps/runtime` starts all four in one process; `docker build --build-arg APP=alert-service .` builds one alone.

### Decisions worth reading

- **Delivery.** Queues are durable and messages are acknowledged after processing. Failures retry with backoff (1, 5, 15, 60 s), then go to a dead-letter queue. Handlers are idempotent, so a redelivery changes nothing. [`message-processor.service.ts`](libs/rabbitmq/src/message-processor.service.ts)
- **Alerting exactly once across a crash.** The gate is an atomic Redis claim and the trigger ID derives from the log batch, so a crash between claiming and publishing cannot lose or double an incident. [`error-rate.evaluator.ts`](apps/ingestor-service/src/signals/error-rate.evaluator.ts)
- **Monitors cannot reach private networks.** Addresses are checked after DNS resolution and on every redirect. [`url-guard.ts`](libs/common/src/security/url-guard.ts)
- **Rate limits count visitors, not the proxy.** The website vouches for the visitor's IP and country with a shared secret. [`visitor.middleware.ts`](libs/common/src/region/visitor.middleware.ts)
- **No AI where Gemini's free plan may not be used.** Its terms exclude users in the EEA, UK and Switzerland, among others. Every model call needs the country of the person it works for, background jobs included; if it is restricted or unknown, no call is made. Visitors still get the ranked suspects and a saved demo report, and one line says why. [`region.ts`](libs/common/src/region/region.ts), [`ai-region.service.ts`](libs/ai/src/ai-region.service.ts)
- **It monitors itself.** With `SELF_PROJECT_ID` set, PulseBoard's own errors and dead letters open incidents in PulseBoard.

## Measured

Measured on 24 December 2026 on one Windows 11 laptop with local Docker datastores, not on the live deployment.

| What | Result | How |
|---|---|---|
| Click to alert | 3.0 s | Shown in the browser by the demo, 4 runs. The demo spaces its errors out, so this is mostly the script |
| Click to root-cause report | 4.8, 4.9, 6.6 and 8.4 s | Same 4 runs, real Gemini (`gemini-flash-lite-latest`) |
| Cold start | 34 to 50 s, 5 starts | Container limited to 0.1 CPU and 512 MB, like Render's free plan |
| Memory after start | 90 to 109 MB | `docker stats`, all four services, 2 readings |
| Broker killed under load | 31 of 31 accepted logs stored once, 1 incident | RabbitMQ killed for 9 s while sending. New logs got a 503 until it returned |

Measured on 25 December 2026 on the same laptop, with Redis's own command counters:

| What | Result | How |
|---|---|---|
| Redis commands, awake but idle | about 78 an hour | 13 in 10 minutes, 1 reading, health-check pings excluded |
| Redis commands per demo simulation | about 250 | 1 run |
| Redis commands per MCP call | 0 | 4 calls on the demo. A search by meaning uses a few, for its daily limits |

## Run it locally

Needs Node 20.11+ (CI uses 24) and Docker. No accounts or keys: reports are mocked until you add a free Gemini key.

```bash
npm ci && npm ci --prefix frontend
cp .env.example .env
cp frontend/.env.local.example frontend/.env.local
npm run infra:up           # PostgreSQL, MongoDB, Redis, RabbitMQ
npm run start:all          # migrates, seeds the demo, starts all four services on :3001
npm run dev --prefix frontend   # http://localhost:3000
```

If a port is taken, move it, e.g. `RABBITMQ_PORT=5673 npm run infra:up`, and update `.env`.

## Tests

| Command | Covers |
|---|---|
| `npm test` | Alert gate, commit scoring, report prompt, region rules, URL guard, MCP quoting and limits, contracts and more |
| `npm run benchmark` | Ranking accuracy on 42 incidents, and that the published numbers are current |
| `npm run build:runtime && npm run test:integration` | The built backend against real datastores, including killing it mid-flow, and the MCP server through the official client |
| `npm run test:e2e --prefix frontend` | Browser tests of the demo, a new client's journey and MCP setup, WCAG A/AA scans of the main pages, 320 px layout |

Integration and browser tests need the Docker datastores and wipe only their own `pulseboard_test` data. CI runs everything, plus lint, types and the Docker build.

## Stack

NestJS 11, TypeScript, RabbitMQ, PostgreSQL (TypeORM), MongoDB Atlas Vector Search (Mongoose), Redis, Gemini through the Vercel AI SDK, Model Context Protocol SDK, Next.js 14, Tailwind CSS, Playwright, Docker, GitHub Actions.

Deployment, environment variables and free-tier limits: [DEPLOYMENT.md](DEPLOYMENT.md).

## License

[MIT](LICENSE)
