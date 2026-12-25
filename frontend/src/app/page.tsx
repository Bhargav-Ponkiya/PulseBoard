import { ArrowRight, BellOff, GitCommit, Github, History, Layers, ScrollText, Sparkles, Workflow } from 'lucide-react';
import Link from 'next/link';
import { AccuracyFigures } from '@/components/accuracy-figures';
import { Logo } from '@/components/logo';
import { McpDemoCommand } from '@/components/mcp-demo-command';
import { ButtonLink } from '@/components/ui';
import { WakePing } from '@/components/wake-ping';
import accuracy from '@/data/accuracy.json';

const { heldOut } = accuracy.ranking;
const REPO_URL = 'https://github.com/Bhargav-Ponkiya/PulseBoard';

function ExampleIncident() {
  return (
    <figure className="relative min-w-0">
      <div className="absolute -inset-px rounded-2xl bg-gradient-to-b from-signal/25 via-line to-transparent" aria-hidden />
      <div className="relative overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl shadow-black/40">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-bad/40 bg-bad/10 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide text-bad">
              <span className="h-1.5 w-1.5 rounded-full bg-bad" /> open
            </span>
            <span className="font-mono text-2xs text-ink-3">checkout-api</span>
          </div>
          <span className="font-mono text-2xs text-ink-3">1 alert · 12 suppressed</span>
        </div>
        <div className="space-y-4 p-5 [overflow-wrap:anywhere]">
          <p className="font-mono text-xs leading-relaxed text-ink">TypeError: Cannot read properties of undefined (reading &apos;price&apos;) in computeTotals (src/cart/totals.ts:48)</p>
          <div className="rounded-lg border border-signal/25 bg-signal/[0.04] p-4">
            <p className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wide text-signal">
              <Sparkles className="h-3.5 w-3.5" aria-hidden /> Root cause · high confidence
            </p>
            <p className="mt-2 text-sm leading-relaxed text-ink">
              Commit <span className="rounded border border-line-strong bg-raised px-1 font-mono text-2xs">C1</span> reads <code className="text-ink">item.variant.price</code>, but most cart items have no variant, so every checkout throws{' '}
              <span className="rounded border border-line-strong bg-raised px-1 font-mono text-2xs">E1</span>.
            </p>
            <p className="mt-2 text-xs text-ink-2">Fix now: revert the commit, then fall back to the product price.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
            <div className="rounded-lg border border-warn/30 p-3">
              <p className="flex items-center gap-1.5 text-2xs uppercase tracking-wide text-warn">
                <GitCommit className="h-3.5 w-3.5" aria-hidden /> Suspect commit
              </p>
              <p className="mt-1.5 truncate text-xs text-ink">checkout: apply member discount before tax</p>
              <pre className="mt-2 overflow-hidden rounded bg-canvas p-2 text-[10.5px] leading-relaxed">
                <span className="block text-bad">- const unit = item.product.price;</span>
                <span className="block text-ok">+ const unit = item.variant.price * …</span>
              </pre>
            </div>
            <div className="rounded-lg border border-line p-3">
              <p className="flex items-center gap-1.5 text-2xs uppercase tracking-wide text-ink-3">
                <History className="h-3.5 w-3.5" aria-hidden /> Seen before
              </p>
              <p className="mt-1.5 text-xs text-ink">A coupon change broke the same field 3 days ago.</p>
              <p className="mt-1 text-2xs text-ink-3">Resolved in 18 min by reverting.</p>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-2xs text-ink-3">Illustration based on the demo workspace’s sample data. The live demo runs the real pipeline.</figcaption>
    </figure>
  );
}

const PROBLEMS = [
  {
    icon: BellOff,
    title: 'Alert storms',
    body: 'One bad deploy fires the same alert fifty times. PulseBoard opens one incident and counts the rest as suppressed.',
  },
  {
    icon: Layers,
    title: 'Context scattered across tools',
    body: 'Logs in one tab, commits in another, last month’s postmortem somewhere else. The incident page puts them side by side.',
  },
  {
    icon: History,
    title: 'Fixing the same bug twice',
    body: 'Resolved incidents keep their root cause. New errors are matched against them by meaning, not just exact text.',
  },
];

const STEPS = [
  { n: '01', title: 'Connect', body: 'Send logs with one HTTP call and a project API key. Add a GitHub push webhook so commits arrive as they happen. Optionally add HTTP checks.' },
  { n: '02', title: 'Detect and correlate', body: 'When a service crosses its error rule, one incident opens. Evidence is grouped by error signature, recent commits are scored against the stack trace, and one is named only when there is evidence against it. Similar past incidents are found with vector search.' },
  { n: '03', title: 'Act on a cited report', body: 'Gemini writes a short root-cause report that must cite the evidence it uses, with a confidence level. If the AI is unavailable, the evidence is still complete.' },
];

const ARCH = [
  { name: 'API gateway', detail: 'Auth, REST API, live stream (SSE), MCP server, GitHub webhook, demo' },
  { name: 'Poller', detail: 'Scheduled HTTP checks with debounce' },
  { name: 'Ingestor', detail: 'Log ingestion, error signatures, alert gate' },
  { name: 'Alert service', detail: 'Correlation, similarity search, AI report, notifications' },
];

export default function LandingPage() {
  return (
    <>
      <WakePing />
      <header className="sticky top-0 z-30 border-b border-line/60 bg-canvas/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-8">
          <Link href="/" aria-label="PulseBoard home">
            <Logo />
          </Link>
          <nav aria-label="Main" className="flex items-center gap-1 sm:gap-2">
            <a href="#how" className="hidden rounded-md px-3 py-2 text-sm text-ink-2 hover:text-ink md:inline">
              How it works
            </a>
            <Link href="/accuracy" className="hidden rounded-md px-3 py-2 text-sm text-ink-2 hover:text-ink md:inline">
              Accuracy
            </Link>
            <a href="#architecture" className="hidden rounded-md px-3 py-2 text-sm text-ink-2 hover:text-ink md:inline">
              Architecture
            </a>
            <Link href="/login" className="rounded-md px-3 py-2 text-sm text-ink-2 hover:text-ink">
              Sign in
            </Link>
            <ButtonLink href="/demo" variant="primary" size="sm">
              Live demo
            </ButtonLink>
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="hairline-grid relative overflow-hidden border-b border-line">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,rgb(var(--signal)/0.08),transparent_70%)]" aria-hidden />
          <div className="relative mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-8 sm:py-24 lg:grid-cols-[1.05fr_1fr] lg:items-center">
            <div className="min-w-0 animate-fade-up">
              <p className="eyebrow text-signal">Open-source incident correlation</p>
              <h1 className="mt-4 font-display text-[2.15rem] font-semibold leading-[1.05] tracking-tight min-[380px]:text-[2.5rem] sm:text-6xl">
                From error spike
                <br />
                to root cause.
              </h1>
              <p className="mt-6 max-w-xl text-base leading-relaxed text-ink-2 sm:text-lg">
                When errors spike, PulseBoard opens one incident instead of fifty alerts, links it to the commit that most likely caused it and to similar past errors, and writes a root-cause report that cites its evidence.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <ButtonLink href="/demo" variant="primary" size="lg">
                  Open the live demo <ArrowRight className="h-4 w-4" aria-hidden />
                </ButtonLink>
                <a href={REPO_URL} target="_blank" rel="noreferrer noopener" className="inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm text-ink-2 hover:text-ink">
                  <Github className="h-4 w-4" aria-hidden /> View the source
                </a>
              </div>
              <p className="mt-4 text-xs text-ink-3">No sign-up. Click “Simulate an incident” and watch it happen.</p>
            </div>
            <ExampleIncident />
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-8" aria-labelledby="problem">
          <p className="eyebrow">The problem</p>
          <h2 id="problem" className="mt-3 max-w-2xl font-display text-3xl font-semibold tracking-tight">The first ten minutes of an incident are spent finding context, not fixing.</h2>
          <div className="mt-10 grid gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-3">
            {PROBLEMS.map(({ icon: Icon, title, body }) => (
              <div key={title} className="bg-surface p-6">
                <Icon className="h-5 w-5 text-signal" aria-hidden />
                <h3 className="mt-4 font-display text-lg font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-2">{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="how" className="border-y border-line bg-surface/40" aria-labelledby="how-title">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-8">
            <p className="eyebrow">How it works</p>
            <h2 id="how-title" className="mt-3 font-display text-3xl font-semibold tracking-tight">Three steps, no agents to install.</h2>
            <ol className="mt-10 grid gap-8 md:grid-cols-3">
              {STEPS.map((s) => (
                <li key={s.n} className="relative border-t border-line-strong pt-6">
                  <span className="font-mono text-sm text-signal">{s.n}</span>
                  <h3 className="mt-2 font-display text-xl font-semibold">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-2">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pt-20 sm:px-8" aria-labelledby="mcp-title">
          <div className="grid gap-8 lg:grid-cols-2 lg:items-center [&>*]:min-w-0">
            <div>
              <p className="eyebrow">In your editor</p>
              <h2 id="mcp-title" className="mt-3 font-display text-3xl font-semibold tracking-tight">Ask Claude Code what broke.</h2>
              <p className="mt-4 text-sm leading-relaxed text-ink-2">
                One command gives Claude Code read-only access to incidents, similar errors and recent commits. Ask “What broke in production?” and it answers with the incident, the suspect commit and the evidence. Try it on the sample shop, without an account.
              </p>
            </div>
            <McpDemoCommand />
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pt-20 sm:px-8" aria-labelledby="accuracy-title">
          <p className="eyebrow">Accuracy</p>
          <h2 id="accuracy-title" className="mt-3 max-w-2xl font-display text-3xl font-semibold tracking-tight">Measured in public, failures included.</h2>
          <AccuracyFigures className="mt-8" />
          <p className="mt-5 max-w-2xl text-sm leading-relaxed text-ink-2">
            From {heldOut.cases} scripted incidents that were never used to tune the ranking. When no commit is to blame, PulseBoard says so.{' '}
            <Link href="/accuracy" className="text-ink underline underline-offset-4 hover:text-signal">
              See every miss and why it happened
            </Link>
          </p>
        </section>

        <section id="architecture" className="mx-auto max-w-6xl px-4 py-20 sm:px-8" aria-labelledby="arch-title">
          <div className="grid gap-12 lg:grid-cols-[1fr_1.1fr]">
            <div>
              <p className="eyebrow">Architecture</p>
              <h2 id="arch-title" className="mt-3 font-display text-3xl font-semibold tracking-tight">Four services, one message bus.</h2>
              <p className="mt-4 text-sm leading-relaxed text-ink-2">
                NestJS microservices communicate only through RabbitMQ. Every queue is durable, messages are acknowledged after processing, failures retry with backoff and then go to a dead-letter queue, and consumers are idempotent, so a restart does not lose or double-count an event. A correlation ID follows each request across services.
              </p>
              <ul className="mt-6 space-y-2 text-sm text-ink-2">
                <li className="flex gap-2">
                  <Workflow className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden /> PostgreSQL for incidents and commits; MongoDB Atlas for logs, metrics and vector search; Redis for alert gating, rate limits and live fan-out.
                </li>
                <li className="flex gap-2">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden /> Gemini for embeddings and reports, with a fallback model and daily caps.
                </li>
                <li className="flex gap-2">
                  <ScrollText className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden /> Next.js dashboard with a live stream over Server-Sent Events.
                </li>
              </ul>
            </div>
            <div className="card p-5" role="img" aria-label="Diagram: the API gateway, poller, ingestor and alert service exchange events through RabbitMQ">
              <div className="grid grid-cols-2 gap-3">
                {ARCH.map((a) => (
                  <div key={a.name} className="rounded-lg border border-line bg-raised/50 p-3">
                    <p className="font-mono text-xs text-ink">{a.name}</p>
                    <p className="mt-1 text-2xs leading-relaxed text-ink-3">{a.detail}</p>
                  </div>
                ))}
              </div>
              <div className="my-3 flex items-center gap-3" aria-hidden>
                <span className="h-px flex-1 bg-line-strong" />
                <span className="rounded-full border border-signal/40 bg-signal/10 px-3 py-1 font-mono text-2xs text-signal">RabbitMQ · retries · DLQ</span>
                <span className="h-px flex-1 bg-line-strong" />
              </div>
              <div className="grid grid-cols-3 gap-3 text-center">
                {['PostgreSQL', 'MongoDB Atlas', 'Redis'].map((d) => (
                  <div key={d} className="rounded-lg border border-dashed border-line-strong p-2.5 font-mono text-2xs text-ink-2 [overflow-wrap:anywhere]">
                    {d}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-16 sm:flex-row sm:items-center sm:px-8">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">See it on a real incident.</h2>
              <p className="mt-2 text-sm text-ink-2">The demo runs on free hosting; if it has been idle, waking it takes about a minute.</p>
            </div>
            <ButtonLink href="/demo" variant="primary" size="lg">
              Open the live demo <ArrowRight className="h-4 w-4" aria-hidden />
            </ButtonLink>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-xs text-ink-3 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>PulseBoard is a personal open-source project.</p>
          <a href={REPO_URL} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 hover:text-ink">
            <Github className="h-3.5 w-3.5" aria-hidden /> Source on GitHub
          </a>
        </div>
      </footer>
    </>
  );
}
