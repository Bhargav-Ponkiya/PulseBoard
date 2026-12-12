import { cn } from '@/lib/format';

/** PulseBoard mark: a heartbeat trace inside a rounded square. */
export function Logo({ className, withWordmark = true }: { className?: string; withWordmark?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden>
        <rect x="1" y="1" width="30" height="30" rx="8" fill="rgb(var(--raised))" stroke="rgb(var(--line-strong))" />
        <path d="M5 17h5l2.5-6 4 12 3-9 2 3H27" fill="none" stroke="rgb(var(--signal))" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {withWordmark && <span className="font-display text-[15px] font-semibold tracking-tight text-ink">PulseBoard</span>}
    </span>
  );
}
