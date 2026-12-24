# Deployment

The backend is one free Render service, the website is on Vercel, and data lives in four free managed services. No card is needed.

## 1. Datastores

| Service | Create | Copy into |
|---|---|---|
| [Neon](https://neon.com) | A free project | `DATABASE_URL` (with `?sslmode=require`) |
| [MongoDB Atlas](https://www.mongodb.com/atlas) | A free M0 cluster, a user limited to one database, network access `0.0.0.0/0` (Render's free plan has no fixed IP) | `MONGODB_URI` (include the database name) |
| [Upstash](https://upstash.com) | A free Redis database | `REDIS_URL` (`rediss://`) |
| [CloudAMQP](https://www.cloudamqp.com) | A free Little Lemur instance | `RABBITMQ_URL` (`amqps://`) |
| [Google AI Studio](https://aistudio.google.com) | An API key | `GEMINI_API_KEY` |

Pick regions close to Render's Oregon region. Tables, indexes and the vector search index are created on first start.

## 2. Render

1. **New > Blueprint**, choose this repository. Render reads [`render.yaml`](render.yaml).
2. Fill in the values it asks for (marked "you" below). Secrets are generated.
3. After the first deploy, copy the service URL into `PUBLIC_API_URL`.
4. Open `<service URL>/status`. All four services and dependencies should be `ok`.

Later pushes to `main` deploy only when CI passes. If you have the older four-service setup, suspend those services once this one works: all free services share the same hours.

| Variable | Set by | Purpose |
|---|---|---|
| `DATABASE_URL`, `MONGODB_URI`, `REDIS_URL`, `RABBITMQ_URL` | you | Datastores |
| `GEMINI_API_KEY` | you | Reports and embeddings |
| `FRONTEND_URL` | you | Website origin, for CORS and links in notifications. Comma-separate several |
| `PUBLIC_API_URL` | you | This service's own URL, shown in setup instructions |
| `PROXY_SECRET` | you | 16+ random characters, the same on Vercel. Without it all visitors share one rate limit |
| `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`, `INTERNAL_SECRET` | Render | Generated. Changing `ENCRYPTION_KEY` makes stored webhook secrets unreadable |
| `PORT`, `API_GATEWAY_URL`, `INGEST_PROXY_TARGET`, `SERVICE_HEALTH_URLS` | blueprint | Loopback wiring between the four services |
| `DEMO_ENABLED` | blueprint | `false` pauses the public demo and says so |
| `COOKIE_SECURE`, `TRUST_PROXY`, `LOG_LEVEL` | blueprint | Production settings |

Optional: `GROQ_API_KEY` (fallback model), `GITHUB_TOKEN` (diffs from private repositories), `SELF_PROJECT_ID` (send PulseBoard's own errors to one of its projects), and limits such as `AI_RCA_DAILY_LIMIT`, `AI_DEMO_RCA_DAILY_LIMIT` and `DEMO_SIMULATIONS_PER_IP_PER_HOUR`. Every variable, with its default, is in [`libs/config/src/env.ts`](libs/config/src/env.ts); a missing or invalid one stops startup with its name.

## 3. Vercel

Import the repository with **Root Directory** `frontend`, then set these for Production and redeploy:

| Variable | Value |
|---|---|
| `API_PROXY_TARGET` | The Render service URL. The build fails without it, so a bad deploy never replaces a good one |
| `NEXT_PUBLIC_API_URL` | The same URL, for the live stream |
| `NEXT_PUBLIC_SITE_URL` | The website's own URL |
| `PROXY_SECRET` | The same value as on Render |

## 4. Free-tier limits

Checked against each provider's documentation on 24 December 2026.

| Service | Limit that matters | When unused | Kept alive by |
|---|---|---|---|
| [Render](https://render.com/docs/free) | 750 hours a month, shared by all free services | Sleeps after 15 minutes, wakes in about a minute | Nothing; it wakes on a visit |
| [Neon](https://neon.com/docs/introduction/plans) | 100 compute hours a month, 1 GB | Compute sleeps after 5 minutes; the project stays | Not needed |
| [Atlas M0](https://www.mongodb.com/docs/atlas/pause-terminate-cluster/) | Small storage quota | Paused after 30 days | Weekly workflow |
| [Upstash](https://upstash.com/docs/redis/help/faq) | 500K commands a month | **Deleted** after about 30 days, with two warning emails | Weekly workflow |
| [CloudAMQP](https://www.cloudamqp.com/docs/faq/) | 1M messages a month, 20 connections | **Deleted** after two months, with a warning email | Weekly workflow |
| [GitHub Actions](https://docs.github.com/actions/managing-workflow-runs/disabling-and-enabling-a-workflow) | n/a | Schedules in public repositories stop after 60 days without repository activity | You: any commit, or **Enable workflow** in the Actions tab |

**Weekly keep-alive.** [`keepalive.yml`](.github/workflows/keepalive.yml) uses each datastore once every Monday. Add `DATABASE_URL`, `MONGODB_URI`, `REDIS_URL` and `RABBITMQ_URL` as repository secrets, then run it once by hand. A failed run emails you. Every visit that wakes the backend also counts as use.

**Keeping Render awake** is off on purpose. A monitor calling `/health` every 10 minutes would remove the wake-up wait, but it uses up to 744 of the 750 shared hours, so any other free service in the workspace would push you over and suspend them all.

## Operations

| Task | Command |
|---|---|
| Use every datastore once | `npm run keepalive` |
| Reset the demo workspace | `PUBLIC_API_URL=... INTERNAL_SECRET=... npm run demo:reset` (it also resets on start when the last reset is over a day old) |
| Run migrations by hand | `DATABASE_URL=... npm run db:migrate` |
| Pause the demo | Set `DEMO_ENABLED=false` on Render |
| Inspect failed messages | Queue `dlq.general` in CloudAMQP; the reason is in the message headers |
