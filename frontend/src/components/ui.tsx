'use client';

import { AlertTriangle, Check, Copy, Loader2, RotateCw } from 'lucide-react';
import Link from 'next/link';
import { forwardRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/format';
import type { IncidentStatus, MonitorStatus, ServiceHealth, Severity } from '@/lib/types';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const variants: Record<Variant, string> = {
  primary: 'bg-signal text-canvas hover:bg-signal/90 font-semibold shadow-[0_0_0_1px_rgb(var(--signal)/0.4),0_8px_24px_-8px_rgb(var(--signal)/0.45)]',
  secondary: 'bg-raised text-ink border border-line-strong hover:border-ink-3 hover:bg-raised/80',
  ghost: 'text-ink-2 hover:text-ink hover:bg-raised',
  danger: 'bg-bad/10 text-bad border border-bad/30 hover:bg-bad/20',
};
const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-9 px-4 text-sm gap-2',
  lg: 'h-11 px-5 text-sm gap-2',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading = false, className, children, disabled, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cn(
        'inline-flex select-none items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors disabled:pointer-events-none disabled:opacity-50',
        variants[variant],
        sizes[size],
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

export function ButtonLink({ href, variant = 'secondary', size = 'md', className, children }: { href: string; variant?: Variant; size?: Size; className?: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className={cn('inline-flex items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors', variants[variant], sizes[size], className)}
    >
      {children}
    </Link>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return (
    <input
      ref={ref}
      className={cn(
        'h-10 w-full rounded-lg border border-line-strong bg-canvas px-3 text-sm text-ink placeholder:text-ink-3 transition-colors focus:border-signal/70 focus:outline-none focus:ring-2 focus:ring-signal/20 disabled:opacity-60',
        className,
      )}
      {...props}
    />
  );
});

export function Field({ label, hint, error, htmlFor, children }: { label: string; hint?: ReactNode; error?: string | null; htmlFor: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-ink">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-bad" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}

export function Card({ className, children, as: As = 'section' }: { className?: string; children: ReactNode; as?: 'section' | 'div' | 'article' }) {
  return <As className={cn('card', className)}>{children}</As>;
}

export function CardHeader({ title, description, action, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-4 border-b border-line px-5 py-4', className)}>
      <div className="min-w-0">
        <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">{title}</h2>
        {description && <div className="mt-0.5 text-xs text-ink-3">{description}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton h-4', className)} aria-hidden />;
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon && <div className="mb-3 rounded-full border border-line bg-raised p-3 text-ink-3">{icon}</div>}
      <p className="font-medium text-ink">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-ink-3">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <AlertTriangle className="h-5 w-5 text-warn" aria-hidden />
      <p className="max-w-md text-sm text-ink-2">{message}</p>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          <RotateCw className="h-3.5 w-3.5" aria-hidden /> Try again
        </Button>
      )}
    </div>
  );
}

export function Notice({ tone = 'info', children, className }: { tone?: 'info' | 'warn' | 'bad' | 'ok'; children: ReactNode; className?: string }) {
  const tones = {
    info: 'border-info/30 bg-info/5 text-ink-2',
    warn: 'border-warn/30 bg-warn/5 text-ink-2',
    bad: 'border-bad/30 bg-bad/5 text-ink-2',
    ok: 'border-ok/30 bg-ok/5 text-ink-2',
  };
  return (
    <div role={tone === 'bad' ? 'alert' : undefined} className={cn('rounded-lg border px-4 py-3 text-sm', tones[tone], className)}>
      {children}
    </div>
  );
}

/** Copy-to-clipboard with an accessible confirmation. */
export function CopyButton({ value, label = 'Copy', className }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className={cn('inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-ink-2 transition-colors hover:bg-raised hover:text-ink', className)}
      aria-label={copied ? 'Copied' : label}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-ok" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
      <span aria-live="polite">{copied ? 'Copied' : label}</span>
    </button>
  );
}

export function CodeBlock({ code, label, className }: { code: string; label?: string; className?: string }) {
  return (
    <div className={cn('overflow-hidden rounded-lg border border-line bg-canvas', className)}>
      <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
        <span className="eyebrow">{label ?? 'code'}</span>
        <CopyButton value={code} />
      </div>
      <pre tabIndex={0} role="region" aria-label="Code" className="scrollbar-thin overflow-x-auto p-4 text-xs leading-relaxed text-ink-2">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/* ---------- status vocabulary ---------- */

const healthTone: Record<ServiceHealth, { dot: string; label: string; text: string }> = {
  incident: { dot: 'bg-bad', label: 'Incident', text: 'text-bad' },
  down: { dot: 'bg-bad', label: 'Down', text: 'text-bad' },
  degraded: { dot: 'bg-warn', label: 'Errors', text: 'text-warn' },
  healthy: { dot: 'bg-ok', label: 'Healthy', text: 'text-ok' },
  no_data: { dot: 'bg-ink-3', label: 'No data', text: 'text-ink-3' },
};

export function Dot({ className, pulse = false }: { className?: string; pulse?: boolean }) {
  return (
    <span className="relative inline-flex h-2 w-2 shrink-0" aria-hidden>
      {pulse && <span className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60', className)} />}
      <span className={cn('relative inline-flex h-2 w-2 rounded-full', className)} />
    </span>
  );
}

export function HealthBadge({ health }: { health: ServiceHealth }) {
  const tone = healthTone[health];
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', tone.text)}>
      <Dot className={tone.dot} pulse={health === 'incident' || health === 'down'} />
      {tone.label}
    </span>
  );
}

const statusStyles: Record<IncidentStatus, string> = {
  open: 'border-bad/40 bg-bad/10 text-bad',
  acknowledged: 'border-warn/40 bg-warn/10 text-warn',
  resolved: 'border-ok/30 bg-ok/10 text-ok',
};

export function StatusPill({ status }: { status: IncidentStatus }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide', statusStyles[status])}>
      <Dot className={status === 'open' ? 'bg-bad' : status === 'acknowledged' ? 'bg-warn' : 'bg-ok'} pulse={status === 'open'} />
      {status}
    </span>
  );
}

export function SeverityTag({ severity }: { severity: Severity }) {
  const styles: Record<Severity, string> = {
    critical: 'text-bad border-bad/40',
    major: 'text-warn border-warn/40',
    minor: 'text-ink-2 border-line-strong',
  };
  return <span className={cn('rounded border px-1.5 py-0.5 font-mono text-2xs uppercase', styles[severity])}>{severity}</span>;
}

export function MonitorStatusDot({ status }: { status: MonitorStatus }) {
  const map: Record<MonitorStatus, string> = { UP: 'bg-ok', DOWN: 'bg-bad', PENDING: 'bg-ink-3', PAUSED: 'bg-ink-3' };
  return <Dot className={map[status]} pulse={status === 'DOWN'} />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line-strong bg-raised px-1.5 py-0.5 text-2xs text-ink-2">{children}</kbd>;
}
