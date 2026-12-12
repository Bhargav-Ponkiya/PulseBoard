'use client';

import { useParams } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { ProjectProvider } from '@/components/project-context';
import { ButtonLink, ErrorState } from '@/components/ui';
import type { Project } from '@/lib/types';
import { useApi } from '@/lib/use-api';

export default function ProjectLayout({ children }: { children: React.ReactNode }) {
  const { projectId } = useParams<{ projectId: string }>();
  const { data: project, error, reload } = useApi<Project>(`/projects/${projectId}`);

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4">
        <ErrorState message={error.status === 404 || error.status === 403 ? 'This project does not exist or you do not have access to it.' : error.message} onRetry={error.status >= 500 || error.status === 0 ? reload : undefined} />
        <ButtonLink href="/app">Go to your projects</ButtonLink>
      </div>
    );
  }
  if (!project) {
    return (
      <div className="flex min-h-screen items-center justify-center" aria-busy="true">
        <div className="skeleton h-1 w-32" />
      </div>
    );
  }
  return (
    <ProjectProvider project={project} reloadProject={reload}>
      <AppShell>{children}</AppShell>
    </ProjectProvider>
  );
}
