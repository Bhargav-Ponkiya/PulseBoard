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

The repository must be on GitHub first. For the live site, pushing before the Vercel step is safe: without `API_PROXY_TARGET` its build fails and the old version stays up.

1. **New > Blueprint**, then **Connect** next to this repository. Render reads [`render.yaml`](render.yaml).
2. Fill in the values marked "you" below and click **Deploy Blueprint**. Render asks for them only this first time; later, change them under the service's **Environment**.
3. Open `<service URL>/status`. All four services and dependencies should be `ok`.
4. Copy `PROXY_SECRET` from **Environment** for the next step.

Later pushes to `main` deploy only when CI passes. If you have the older four-service setup, suspend those services once this one works: all free services share the same hours.

| Variable | Set by | Purpose |
|---|---|---|
| `DATABASE_URL`, `MONGODB_URI`, `REDIS_URL`, `RABBITMQ_URL` | you | Datastores |
| `GEMINI_API_KEY` | you | Reports and embeddings |
| `FRONTEND_URL` | blueprint | Website origin, for CORS and links in notifications. Change it in `render.yaml` for your own copy; comma-separate several |
| `PROXY_SECRET` | Render | Generated. Needed on Vercel too: it proves which visitor and country a request comes from. Without it all visitors share one rate limit and AI is off for everyone |
| `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`, `INTERNAL_SECRET` | Render | Generated. Changing `ENCRYPTION_KEY` makes stored webhook secrets unreadable and stops every MCP token |
| `PORT`, `API_GATEWAY_URL`, `INGEST_PROXY_TARGET`, `SERVICE_HEALTH_URLS` | blueprint | Loopback wiring between the four services |
| `DEMO_ENABLED` | blueprint | `false` pauses the public demo and says so |
| `COOKIE_SECURE`, `TRUST_PROXY`, `LOG_LEVEL` | blueprint | Production settings |

Optional: `GROQ_API_KEY` (fallback model), `GITHUB_TOKEN` (diffs from private repositories), `SELF_PROJECT_ID` (send PulseBoard's own errors to one of its projects), `PUBLIC_API_URL` (only outside Render, which provides it), and limits such as `AI_RCA_DAILY_LIMIT`, `AI_DEMO_RCA_DAILY_LIMIT` and `DEMO_SIMULATIONS_PER_IP_PER_HOUR`. Every variable, with its default, is in [`libs/config/src/env.ts`](libs/config/src/env.ts); a missing or invalid one stops startup with its name.

**Region gate.** Google's [terms](https://ai.google.dev/gemini-api/terms) don't allow the free Gemini plan for users in the EEA, UK or Switzerland, or outside its [available regions](https://ai.google.dev/gemini-api/docs/available-regions). Vercel tells the API each visitor's country, and no model is called for restricted or unknown ones. Background work and MCP requests follow the project owner's latest sign-in. Set `REGION_GATE=false` only on a paid Gemini plan.

**MCP.** `/mcp` and `/mcp/demo` need no settings. They are called on the Render address directly. The limit of 60 requests a minute, per token or per demo visitor, is kept in memory, so it costs no Redis commands; with several instances each allows the full limit.

## 3. Vercel

Import the repository with **Root Directory** `frontend`. In the project's **Environment Variables**, add these two for Production, then redeploy (**Deployments**, the latest production deployment, **⋯ > Redeploy**):

| Variable | Value |
|---|---|
| `API_PROXY_TARGET` | The Render service URL. The build fails without it, so a bad deploy never replaces a good one |
| `PROXY_SECRET` | The value from Render |

To check: `<site>/api/region` should show your country.

## 4. Free-tier limits

Checked against each provider's documentation on 25 December 2026.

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
