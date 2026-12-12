'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ApiError, login, register } from '@/lib/api';
import { Button, ButtonLink, Card, Field, Input, Notice } from './ui';

/** Sign-in and sign-up share one form. */
export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const router = useRouter();
  const params = useSearchParams();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextPath = params.get('next');
  const safeNext = nextPath && nextPath.startsWith('/app') ? nextPath : '/app';

  return (
    <>
      <h1 className="font-display text-2xl font-semibold tracking-tight">{mode === 'login' ? 'Sign in' : 'Create your workspace'}</h1>
      <p className="mt-2 text-sm text-ink-2">{mode === 'login' ? 'Welcome back.' : 'Free, no credit card. Connect a service in about five minutes.'}</p>
      <Card as="div" className="mt-6 p-5">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              if (mode === 'login') await login(email.trim(), password);
              else await register(name.trim(), email.trim(), password);
              router.replace(mode === 'register' ? '/app/new' : safeNext);
            } catch (err) {
              setError(err instanceof ApiError ? (err.status === 401 ? 'Email or password is incorrect.' : err.message) : 'Something went wrong.');
              setBusy(false);
            }
          }}
        >
          {mode === 'register' && (
            <Field label="Name" htmlFor="name">
              <Input id="name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
            </Field>
          )}
          <Field label="Email" htmlFor="email">
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password" htmlFor="password" hint={mode === 'register' ? 'At least 10 characters, with a letter and a digit.' : undefined}>
            <Input
              id="password"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={mode === 'register' ? 10 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {error && <Notice tone="bad">{error}</Notice>}
          <Button type="submit" variant="primary" loading={busy} className="w-full">
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </Button>
        </form>
      </Card>
      <p className="mt-6 text-center text-sm text-ink-3">
        {mode === 'login' ? (
          <>
            New here?{' '}
            <Link href="/register" className="text-signal hover:underline">
              Create an account
            </Link>
          </>
        ) : (
          <>
            Already have an account?{' '}
            <Link href="/login" className="text-signal hover:underline">
              Sign in
            </Link>
          </>
        )}
      </p>
      <div className="mt-8 border-t border-line pt-6 text-center">
        <p className="text-xs text-ink-3">Just looking?</p>
        <ButtonLink href="/demo" variant="ghost" size="sm" className="mt-2">
          Open the live demo instead
        </ButtonLink>
      </div>
    </>
  );
}
