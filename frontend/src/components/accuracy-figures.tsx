import accuracy from '@/data/accuracy.json';
import { cn } from '@/lib/format';

const { unseen } = accuracy.ranking;
const { heldOut, independent } = accuracy.before;
const was = (key: keyof typeof heldOut) => heldOut[key] + independent[key];

const FIGURES = [
  { label: 'Right commit ranked first', value: unseen.rightFirst, total: unseen.withCause, before: was('rightFirst') },
  { label: 'Right commit in the top 3', value: unseen.rightInTop3, total: unseen.withCause, before: was('rightInTop3') },
  { label: 'Wrong commit blamed when another was at fault', value: unseen.wrongBlamed, total: unseen.withCause, before: was('wrongBlamed') },
  { label: 'Innocent commit blamed when none was at fault', value: unseen.falseBlame, total: unseen.withoutCause, before: was('falseBlame') },
];

/** The headline figures, on incidents the ranking was never tuned on. Counts instead of percentages, because the sample is small. */
export function AccuracyFigures({ className }: { className?: string }) {
  return (
    <dl className={cn('grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4', className)}>
      {FIGURES.map((f) => (
        <div key={f.label} className="flex flex-col-reverse justify-end bg-surface p-6">
          <dt className="mt-2 text-sm leading-relaxed text-ink-2">
            {f.label}
            <span className="mt-1 block text-xs text-ink-3">Before this benchmark: {f.before} of {f.total}</span>
          </dt>
          <dd className="num font-display text-4xl font-semibold tracking-tight">
            {f.value} <span className="text-lg font-normal text-ink-3">of {f.total}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
