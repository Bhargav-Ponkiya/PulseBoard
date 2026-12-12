import { clsx, type ClassValue } from 'clsx';
import { formatDistanceToNowStrict } from 'date-fns';
import { twMerge } from 'tailwind-merge';

/** Merges Tailwind class names. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** "3 min ago" style relative time. */
export function ago(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const date = new Date(iso);
  if (Date.now() - date.getTime() < 10_000) return 'just now';
  return `${formatDistanceToNowStrict(date)} ago`;
}

/** Clock time with seconds, in the viewer's locale. */
export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** Date and time, short. */
export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Human duration between two instants (or until now). */
export function duration(fromIso: string, toIso?: string | null): string {
  const ms = Math.max(0, (toIso ? new Date(toIso).getTime() : Date.now()) - new Date(fromIso).getTime());
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Milliseconds as "820 ms" or "4.3 s". */
export function ms(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'n/a';
  return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(1)} s`;
}

/** Compact counts: 1.2k. */
export function count(value: number): string {
  return Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

/** Short commit SHA. */
export const sha7 = (sha: string): string => sha.slice(0, 7);
