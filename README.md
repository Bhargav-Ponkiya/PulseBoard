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

[54 scripted incidents](benchmark/cases) with a known cause: 36 caused by a commit (in 18 of them another commit looks more suspicious) and 18 that no commit caused. Each is surrounded by ten ordinary commits, except one where nothing was deployed.

- **Held out:** 18 incidents, written before the ranking was changed and never used to tune it.
- **Independent:** 12 incidents, written by a separate AI reviewer that had not seen the ranking or the other incidents. The most realistic test here, and the hardest.
- **Tuning:** 24 incidents the ranking was improved on, so expect it to look good there.

```bash
npm ci && npm run benchmark   # reproduces everything below; no keys, database or AI call
```

<!-- benchmark:start (written by: npm run benchmark -- --write) -->

| Ranking, in code | Held out (18) | Independent (12) | Tuning (24) |
|---|---|---|---|
| Right commit first | **7 of 12** (was 4) | **3 of 8** (was 1) | 14 of 16 |
| Right commit in the top 3 | **7 of 12** (was 5) | **7 of 8** (was 6) | 15 of 16 |
| Innocent commit blamed when none was at fault | **0 of 6** (was 6) | **0 of 4** (was 4) | 0 of 8 |
| Wrong commit blamed when another was at fault | **0 of 12** (was 8) | **2 of 8** (was 7) | 0 of 16 |

"Was" is the ranking before this benchmark existed (commit `5991920`), on the same incidents.

| AI report (`gemini-flash-lite-latest`, 2026-12-25) | Held out | Independent | Tuning |
|---|---|---|---|
| Named the right commit | **7 of 12** | **7 of 8** | 15 of 16 |
| Blamed an innocent commit when none was at fault | **0 of 6** | **0 of 4** | 0 of 8 |
| Blamed the wrong commit when another was at fault | **0 of 12** | **0 of 8** | 0 of 16 |

**Citations that are real:** 186 of 186 references (E1, C2) and 110 of 111 file names and commit hashes, over all 54 reports; 1 did not exist. Real means that it exists in the evidence, not that it proves the point.

**Without diffs**, when PulseBoard can't read the repository on GitHub, the ranking is clearly worse. On the 30 held-out and independent incidents: right commit first 6 of 20, wrong commit blamed 6 of 20, innocent commit blamed 4 of 10.

**Where the ranking fails, and why:**

| Case | What happened | Result | Why | AI report |
|---|---|---|---|---|
| H02 | Python module moved, one import left behind. The weekly task still imports the old path and only runs once a week. | Named nobody | The error writes the module as scoring.utils.dates, the commit as scoring/utils/dates.py. The ranking puts it first but does not see that they are the same. | Got it |
| H05 | Dropped index makes queries time out hours later. The customer index was used, and the evening load made it show. | Named nobody | A slow query does not say which index is missing, and the commit was seven hours old. | Missed too |
| H06 | Body limit lowered in configuration, blamed on the upload form. Photos are sent as JSON and exceed 100 kB. | Named nobody | The error was thrown inside a library, and the changed option is not named in it. | Missed too |
| H07 | Slow regular expression blocks the event loop. The expression backtracks for minutes on long addresses. | Named nobody | The stack trace shows the timer that gave up, not the code that was blocking. | Missed too |
| H08 | Written three days ago, merged just now. The branch was merged minutes before. Git keeps the time the commit was written. | Named nobody | PulseBoard goes by the time recorded in the commit and does not know when it was deployed. This one says three days ago, outside the 48 hours it looks at. | Missed too |
| H10 | Major upgrade of the HTTP library. Version 14 has no CommonJS default export. | Named nobody | The error names the library only as the short word got. Even counted, one shared word is too weak to name a commit or lift it into the top 3. | Missed too |
| B02 | Go pool size cut, handler refactor looks guilty. Pool cut from 40 to 4, so requests queue for a connection. The handler change is only a rename. | Wrong commit | The connection pool was cut in configuration, which is not in the stack trace. A harmless rename had just touched the failing line, so that commit was blamed. | Got it |
| B05 | Auth header renamed in gateway; profile page change is newer. The API still expects x-user-token. | Named nobody | The renamed header matched only as separate words (user, token, header), not as one name. That is too weak to name the commit. | Got it |
| B06 | Memory leak from cache shipped hours earlier. An unbounded Map keeps every result until the process runs out of memory. | Named nobody | An out-of-memory crash names no code, so nothing matches, and the commit was hours old. | Missed too |
| B07 | React build reads property of undefined after API shape change. The response key changed from teams to items, so TeamList maps over undefined. | Named nobody | The stack trace points into a bundled file without source paths, so it cannot be compared with the changed files. | Got it |
| B08 | PHP library upgrade broke PDF export. The major upgrade removed set_paper(). | Wrong commit | The cause was a library upgrade in composer.json. A commit to the calling file, which is in the stack trace, was blamed instead. | Got it |
| T12 | Memory leak shipped the day before. The list of recent requests is never trimmed. The crash carries no trace of it. | Named nobody | The crash names no file, function or word from the commit, so there is nothing to match. | Missed too |
| T13 | A test-only commit repeats the words of the error. Links now expire before the email is read. | Named nobody | The commit changed a constant in another file. It shares a folder and one word with the error, which is too little to name it. | Got it |
| T15 | Rounding helper breaks payments far away. 19.99 * 100 is 1998.9999999999998. | Named nobody | The helper is not in the stack trace, because it returned a wrong value instead of failing. | Got it |

H is held out, B independent, T tuning.

<!-- benchmark:end -->

**What this doesn't show.** The incidents are scripted, and the author of the ranking wrote the held-out ones, so real incidents will be harder. The sample is small: read counts, not percentages. The AI wrote one report per incident; another run can differ. The reports are saved in [`ai-answers.json`](benchmark/ai-answers.json), and `npm run benchmark:ai -- --country=XX` asks the model again with your own free key.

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
| `npm run benchmark` | Ranking accuracy on 54 incidents, and that the published numbers are current |
| `npm run build:runtime && npm run test:integration` | The built backend against real datastores, including killing it mid-flow, and the MCP server through the official client |
| `npm run test:e2e --prefix frontend` | Browser tests of the demo, a new client's journey and MCP setup, WCAG A/AA scans of the main pages, 320 px layout |

Integration and browser tests need the Docker datastores and wipe only their own `pulseboard_test` data. CI runs everything, plus lint, types and the Docker build.

## Stack

NestJS 11, TypeScript, RabbitMQ, PostgreSQL (TypeORM), MongoDB Atlas Vector Search (Mongoose), Redis, Gemini through the Vercel AI SDK, Model Context Protocol SDK, Next.js 14, Tailwind CSS, Playwright, Docker, GitHub Actions.

Deployment, environment variables and free-tier limits: [DEPLOYMENT.md](DEPLOYMENT.md).

## License

[MIT](LICENSE)
