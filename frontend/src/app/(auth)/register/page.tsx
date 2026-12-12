import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthForm } from '@/components/auth-form';
import { MinimalLayout } from '@/components/minimal-layout';

export const metadata: Metadata = { title: 'Create an account' };

export default function RegisterPage() {
  return (
    <MinimalLayout>
      <Suspense>
        <AuthForm mode="register" />
      </Suspense>
    </MinimalLayout>
  );
}
