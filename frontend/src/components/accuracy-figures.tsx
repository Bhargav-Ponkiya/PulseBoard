import accuracy from '@/data/accuracy.json';
import { cn } from '@/lib/format';

const { heldOut } = accuracy.ranking;
const { before } = accuracy;

const FIGURES = [
  { label: 'Right commit ranked first', value: heldOut.rightFirst, total: heldOut.withCause, before: before.rightFirst },
  { label: 'Right commit in the top 3', value: heldOut.rightInTop3, total: heldOut.withCause, before: before.rightInTop3 },
  { label: 'Innocent commit blamed when none was at fault', value: heldOut.falseBlame, total: heldOut.withoutCause, before: before.falseBlame },
];

/** The three published figures. Counts instead of percentages, because the sample is small. */
export function AccuracyFigures({ className }: { className?: string }) {
  return (
    <dl className={cn('grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3', className)}>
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
