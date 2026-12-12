'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { MinimalLayout } from '@/components/minimal-layout';
import { Button, Card, Field, Input, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { User } from '@/lib/types';

export default function AccountPage() {
  const user = useSession((s) => s.user);
  const token = useSession((s) => s.accessToken);
  const setSession = useSession((s) => s.set);
  const [name, setName] = useState(user?.name ?? '');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  if (!user) return null;
  const run = async (key: string, fn: () => Promise<void>, ok: string): Promise<void> => {
    setBusy(key);
    setMessage(null);
    try {
      await fn();
      setMessage({ tone: 'ok', text: ok });
    } catch (e) {
      setMessage({ tone: 'bad', text: e instanceof ApiError ? e.message : 'The change failed.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <MinimalLayout wide>
      <Link href="/app" className="inline-flex items-center gap-1.5 text-xs text-ink-3 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back to the dashboard
      </Link>
      <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight">Account</h1>
      {user.isDemo ? (
        <Notice tone="info" className="mt-6">
          You are using a temporary, read-only demo session. <Link href="/register" className="text-signal hover:underline">Create an account</Link> to keep your own projects.
        </Notice>
      ) : (
        <div className="mt-6 space-y-6">
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
          <Card as="div" className="p-5">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void run(
                  'profile',
                  async () => {
                    const updated = await api<User>('/auth/me', { method: 'PATCH', body: { name } });
                    if (token) setSession({ ...user, ...updated }, token);
                  },
                  'Profile saved.',
                );
              }}
            >
              <Field label="Email" htmlFor="a-email">
                <Input id="a-email" value={user.email} disabled />
              </Field>
              <Field label="Name" htmlFor="a-name">
                <Input id="a-name" required value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
              </Field>
              <Button type="submit" loading={busy === 'profile'}>
                Save profile
              </Button>
            </form>
          </Card>
          <Card as="div" className="p-5">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void run(
                  'password',
                  async () => {
                    await api('/auth/me/password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
                    setCurrent('');
                    setNext('');
                  },
                  'Password changed. Other sessions were signed out.',
                );
              }}
            >
              <h2 className="font-display font-semibold">Change password</h2>
              <Field label="Current password" htmlFor="a-cur">
                <Input id="a-cur" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
              </Field>
              <Field label="New password" htmlFor="a-new" hint="At least 10 characters, with a letter and a digit.">
                <Input id="a-new" type="password" autoComplete="new-password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} />
              </Field>
              <Button type="submit" loading={busy === 'password'}>
                Change password
              </Button>
            </form>
          </Card>
        </div>
      )}
    </MinimalLayout>
  );
}
