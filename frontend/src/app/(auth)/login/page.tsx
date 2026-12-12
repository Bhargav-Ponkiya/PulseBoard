import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthForm } from '@/components/auth-form';
import { MinimalLayout } from '@/components/minimal-layout';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <MinimalLayout>
      <Suspense>
        <AuthForm mode="login" />
      </Suspense>
    </MinimalLayout>
  );
}
