'use client';

import { Activity, AlertOctagon, Gauge, LogOut, Menu, Radio, ScrollText, Settings, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { logout } from '@/lib/api';
import { cn } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { Project } from '@/lib/types';
import { useApi } from '@/lib/use-api';
import { useTitle } from '@/lib/use-title';
import { Logo } from './logo';
import { useProject } from './project-context';
import { Dot } from './ui';

const NAV = [
  { href: '', label: 'Overview', icon: Gauge },
  { href: '/incidents', label: 'Incidents', icon: AlertOctagon },
  { href: '/logs', label: 'Logs', icon: ScrollText },
  { href: '/monitors', label: 'Monitors', icon: Activity },
  { href: '/settings', label: 'Settings', icon: Settings },
] as const;

function LiveIndicator() {
  const { live } = useProject();
  const map = {
    live: { dot: 'bg-ok', text: 'Live', pulse: true },
    connecting: { dot: 'bg-ink-3', text: 'Connecting', pulse: false },
    reconnecting: { dot: 'bg-warn', text: 'Reconnecting', pulse: false },
    offline: { dot: 'bg-bad', text: 'Offline', pulse: false },
  }[live];
  return (
    <span className="inline-flex items-center gap-2 text-xs text-ink-2" role="status" aria-live="polite">
      <Dot className={map.dot} pulse={map.pulse} />
      {map.text}
    </span>
  );
}

function Nav({ base, onNavigate }: { base: string; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Project" className="space-y-0.5">
      {NAV.map(({ href, label, icon: Icon }) => {
        const target = `${base}${href}`;
        const active = href === '' ? pathname === base : pathname.startsWith(target);
        return (
          <Link
            key={label}
            href={target}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
              active ? 'bg-raised text-ink' : 'text-ink-2 hover:bg-raised/60 hover:text-ink',
            )}
          >
            <Icon className={cn('h-4 w-4', active ? 'text-signal' : 'text-ink-3')} aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function ProjectSwitcher() {
  const { project } = useProject();
  const router = useRouter();
  const user = useSession((s) => s.user);
  const { data: projects } = useApi<Project[]>(user?.isDemo ? null : '/projects');
  if (user?.isDemo || !projects || projects.length < 2) {
    return (
      <div className="rounded-lg border border-line px-3 py-2">
        <p className="eyebrow">Project</p>
        <p className="truncate text-sm font-medium text-ink">{project.name}</p>
      </div>
    );
  }
  return (
    <label className="block rounded-lg border border-line px-3 py-2">
      <span className="eyebrow">Project</span>
      <select
        className="mt-0.5 w-full cursor-pointer bg-transparent text-sm font-medium text-ink focus:outline-none"
        value={project.id}
        onChange={(e) => (e.target.value === '__new' ? router.push('/app/new') : router.push(`/app/${e.target.value}`))}
      >
        {projects.map((p) => (
          <option key={p.id} value={p.id} className="bg-surface">
            {p.name}
          </option>
        ))}
        <option value="__new" className="bg-surface">
          + New project
        </option>
      </select>
    </label>
  );
}

function UserBlock() {
  const user = useSession((s) => s.user);
  const router = useRouter();
  if (!user) return null;
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line pt-4">
      <Link href="/app/account" className="min-w-0 rounded-md px-1 hover:text-ink">
        <p className="truncate text-sm text-ink">{user.isDemo ? 'Demo visitor' : user.name}</p>
        <p className="truncate text-2xs text-ink-3">{user.isDemo ? 'Read-only session' : user.email}</p>
      </Link>
      <button
        type="button"
        onClick={async () => {
          await logout();
          router.replace(user.isDemo ? '/' : '/login');
        }}
        className="rounded-md p-2 text-ink-3 hover:bg-raised hover:text-ink"
        aria-label={user.isDemo ? 'Leave the demo' : 'Sign out'}
        title={user.isDemo ? 'Leave the demo' : 'Sign out'}
      >
        <LogOut className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { project, region } = useProject();
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const base = `/app/${project.id}`;

  useEffect(() => setOpen(false), [pathname]);

  const sidebar = (
    <div className="flex h-full flex-col gap-6 p-4">
      <Link href="/" className="px-1" aria-label="PulseBoard home">
        <Logo />
      </Link>
      <ProjectSwitcher />
      <Nav base={base} onNavigate={() => setOpen(false)} />
      <div className="mt-auto space-y-4">
        <div className="px-1">
          <LiveIndicator />
        </div>
        <UserBlock />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 hidden h-screen border-r border-line bg-surface/40 lg:block">{sidebar}</aside>

      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-canvas/90 px-4 py-3 backdrop-blur lg:hidden">
        <Logo />
        <div className="flex items-center gap-3">
          <LiveIndicator />
          <button type="button" className="rounded-md p-2 text-ink-2 hover:bg-raised" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}>
            <Menu className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className="absolute inset-0 bg-canvas/70 backdrop-blur-sm" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-line bg-surface">
            <button type="button" className="absolute right-3 top-3 rounded-md p-2 text-ink-2 hover:bg-raised" aria-label="Close menu" onClick={() => setOpen(false)}>
              <X className="h-5 w-5" aria-hidden />
            </button>
            {sidebar}
          </div>
        </div>
      )}

      <div className="min-w-0">
        {project.isDemo && (
          <div className="border-b border-line bg-signal/[0.06] px-4 py-2.5 text-center text-xs text-ink-2 sm:px-8">
            <Radio className="mr-1.5 inline h-3.5 w-3.5 text-signal" aria-hidden />
            You are in the read-only demo workspace with sample data. Use <span className="text-ink">Simulate an incident</span> to run the real pipeline.{' '}
            <Link href="/register" className="text-signal underline underline-offset-4 hover:no-underline">
              Create your own workspace
            </Link>
          </div>
        )}
        {region?.notice && (
          <p role="note" className="border-b border-line bg-warn/[0.06] px-4 py-2.5 text-center text-xs text-ink-2 sm:px-8">
            {region.notice} {project.isDemo ? 'You still get the ranked suspects, the evidence and a saved report.' : 'You still get the ranked suspects and the evidence.'}
          </p>
        )}
        <main id="main" className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-8 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  useTitle(title);
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {description && <div className="mt-1 text-sm text-ink-2">{description}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
