import { ArrowLeft, Github } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AccuracyFigures } from '@/components/accuracy-figures';
import { Logo } from '@/components/logo';
import { ButtonLink } from '@/components/ui';
import accuracy from '@/data/accuracy.json';

const REPO_URL = 'https://github.com/Bhargav-Ponkiya/PulseBoard';

export const metadata: Metadata = {
  title: 'Accuracy',
  description: 'How often PulseBoard finds the commit that broke production, measured on scripted incidents, with every miss explained.',
};

const { ranking, reports, misses } = accuracy;

/** Published accuracy figures and every miss. The numbers come from `npm run benchmark` in the repository. */
export default function AccuracyPage() {
  const total = ranking.unseen.cases + ranking.tuning.cases;
  const reportOnlyMisses = reports.misses.filter((r) => !misses.some((m) => m.id === r.id));
  return (
    <>
      <header className="border-b border-line/60">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3 sm:px-8">
          <Link href="/" aria-label="PulseBoard home">
            <Logo />
          </Link>
          <ButtonLink href="/demo" variant="primary" size="sm">
            Live demo
          </ButtonLink>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-4xl px-4 py-12 sm:px-8 sm:py-16">
        <Link href="/" className="inline-flex items-center gap-1.5 text-xs text-ink-3 hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Home
        </Link>
        <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight sm:text-5xl">How often is it right?</h1>
        <p className="mt-5 max-w-2xl text-base leading-relaxed text-ink-2">
          We measured it on {total} scripted incidents whose cause is known. These figures are for the {ranking.unseen.cases} that were never used to improve the ranking. {ranking.independent.cases} of those come from a separate AI reviewer that had not seen the ranking, and they are the hardest: right commit first in {ranking.independent.rightFirst} of {ranking.independent.withCause}.
        </p>

        <AccuracyFigures className="mt-8" />
        <p className="mt-3 text-sm leading-relaxed text-ink-3">
          In the other misses it named nobody, which costs you time but doesn’t send you after a colleague’s innocent change.
        </p>

        <section className="mt-14" aria-labelledby="misses">
          <h2 id="misses" className="font-display text-2xl font-semibold tracking-tight">Every miss, and why</h2>
          <ul className="mt-5 divide-y divide-line rounded-xl border border-line">
            {misses.map((m) => (
              <li key={m.id} className="p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 className="text-[15px] font-semibold text-ink">{m.title}</h3>
                  <span className="text-2xs text-ink-3">
                    {m.id} · {m.set}
                  </span>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{m.truth}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-3">
                  <span className="text-ink-2">{m.blamed ? `Blamed “${m.blamed}” instead:` : 'Named nobody:'}</span> {m.why}
                </p>
                {m.reportRight && <p className="mt-1.5 text-sm text-ok">The AI report did name the right commit.</p>}
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-14" aria-labelledby="reports">
          <h2 id="reports" className="font-display text-2xl font-semibold tracking-tight">The AI report</h2>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-2">
            Gemini reads what the ranking collected and writes the report. On the {ranking.unseen.cases} unseen incidents it named the right commit in {reports.unseen.rightBlamed} of {reports.unseen.withCause}, the wrong one in {reports.unseen.wrongBlamed}, and blamed an innocent one in {reports.unseen.falseBlame} of {reports.unseen.withoutCause}. Over all {total} reports, {reports.realRefs} of {reports.refs} references to evidence were real, and so were {reports.realNames} of {reports.names} file names and commit hashes. Real means that it exists, not that it proves the point.
          </p>
          <p className="mt-2 text-xs text-ink-3">
            {reports.model}, {reports.writtenOn}, one report per incident.
          </p>
          {reportOnlyMisses.length > 0 && (
            <>
              <h3 className="mt-6 text-[15px] font-semibold">Where only the report was wrong</h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink-2">
                {reportOnlyMisses.map((m) => (
                  <li key={m.id}>
                    {m.title}: {m.named ? `it blamed “${m.named}”` : 'it named no commit'}. {m.truth}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="mt-14" aria-labelledby="limits">
          <h2 id="limits" className="font-display text-2xl font-semibold tracking-tight">What these numbers don’t show</h2>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink-2">
            <li>The incidents are scripted, not real ones, and the ranking’s author wrote most of them. Real incidents are messier.</li>
            <li>The sample is small, so read them as counts, not percentages.</li>
            <li>
              They assume that PulseBoard can read the repository’s diffs on GitHub. Without them, the right commit came first in {ranking.unseenWithoutDiffs.rightFirst} of {ranking.unseenWithoutDiffs.withCause}, the wrong one was blamed in {ranking.unseenWithoutDiffs.wrongBlamed}, and an innocent one in {ranking.unseenWithoutDiffs.falseBlame} of {ranking.unseenWithoutDiffs.withoutCause}.
            </li>
          </ul>
        </section>

        <section className="mt-14 rounded-xl border border-line bg-surface p-6" aria-labelledby="check">
          <h2 id="check" className="font-display text-lg font-semibold">Check it yourself</h2>
          <p className="mt-2 text-sm text-ink-2">No keys, accounts or database needed. It makes no AI call: the reports are saved in the repository.</p>
          <pre tabIndex={0} role="region" aria-label="Commands" className="scrollbar-thin mt-4 overflow-x-auto rounded-md border border-line bg-canvas p-3 text-xs leading-relaxed text-ink">
            {`git clone ${REPO_URL}\ncd PulseBoard && npm ci\nnpm run benchmark`}
          </pre>
          <a href={`${REPO_URL}/tree/main/benchmark`} target="_blank" rel="noreferrer noopener" className="mt-4 inline-flex items-center gap-1.5 text-sm text-ink-2 hover:text-ink">
            <Github className="h-4 w-4" aria-hidden /> Read the incidents
          </a>
        </section>
      </main>
    </>
  );
}
