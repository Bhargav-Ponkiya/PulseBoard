'use client';

import { cn, clock } from '@/lib/format';
import type { LogLevel, LogLine } from '@/lib/types';

export const levelStyles: Record<LogLevel, string> = {
  debug: 'text-ink-3',
  info: 'text-info',
  warn: 'text-warn',
  error: 'text-bad',
  fatal: 'text-bad font-semibold',
};

/** Terminal-style log lines. Newest first. */
export function LogStream({ logs, highlight, onSelect, className }: { logs: LogLine[]; highlight?: Set<string>; onSelect?: (log: LogLine) => void; className?: string }) {
  return (
    <ul tabIndex={0} className={cn('scrollbar-thin divide-y divide-line/60 overflow-y-auto font-mono text-xs', className)} aria-label="Log lines">
      {logs.map((log) => {
        const content = (
          <>
            <span className="num shrink-0 text-ink-3">{clock(log.timestamp)}</span>
            <span className={cn('w-11 shrink-0 uppercase', levelStyles[log.level])}>{log.level}</span>
            <span className="hidden w-28 shrink-0 truncate text-ink-3 sm:inline">{log.service}</span>
            <span className={cn('min-w-0 flex-1 break-words', log.level === 'error' || log.level === 'fatal' ? 'text-ink' : 'text-ink-2')}>{log.message}</span>
          </>
        );
        return (
          <li key={log.id} className={cn(highlight?.has(log.id) && 'animate-fade-up bg-raised/40')}>
            {onSelect ? (
              <button type="button" onClick={() => onSelect(log)} className="flex w-full gap-3 px-4 py-1.5 text-left hover:bg-raised/50">
                {content}
              </button>
            ) : (
              <div className="flex gap-3 px-4 py-1.5">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
