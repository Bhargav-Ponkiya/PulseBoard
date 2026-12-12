'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { refreshSession } from '@/lib/api';
import { useSession } from '@/lib/session';

/** Restores the session from the refresh cookie; sends anonymous visitors to sign in. */
export function SessionGuard({ children }: { children: ReactNode }) {
  const status = useSession((s) => s.status);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === 'unknown') void refreshSession();
  }, [status]);

  useEffect(() => {
    if (status === 'anonymous') router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [status, router, pathname]);

  if (status !== 'authenticated') {
    return (
      <div className="flex min-h-screen items-center justify-center" aria-busy="true">
        <span className="sr-only">Loading your session</span>
        <div className="skeleton h-1 w-32" />
      </div>
    );
  }
  return <>{children}</>;
}
