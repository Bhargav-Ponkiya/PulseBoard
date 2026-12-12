'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { ErrorState } from '@/components/ui';
import type { Project } from '@/lib/types';
import { useApi } from '@/lib/use-api';

/** Sends the user to their first project, or to project creation. */
export default function AppIndex() {
  const router = useRouter();
  const { data, error, reload } = useApi<Project[]>('/projects');
  useEffect(() => {
    if (!data) return;
    router.replace(data.length > 0 ? `/app/${data[0].id}` : '/app/new');
  }, [data, router]);
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  return (
    <div className="flex min-h-screen items-center justify-center" aria-busy="true">
      <div className="skeleton h-1 w-32" />
    </div>
  );
}
