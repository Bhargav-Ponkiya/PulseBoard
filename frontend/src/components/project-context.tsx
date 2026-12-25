'use client';

import { createContext, useCallback, useContext, useRef, type ReactNode } from 'react';
import { useLive, type LiveState } from '@/lib/use-live';
import type { LiveEvent, Project, Region } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type Listener = (event: LiveEvent) => void;

interface ProjectContextValue {
  project: Project;
  reloadProject: () => Promise<void>;
  live: LiveState;
  /** Undefined until known. */
  region: Region | undefined;
  subscribe: (listener: Listener) => () => void;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

/** One live connection per project, shared by every component on the page. */
export function ProjectProvider({ project, reloadProject, children }: { project: Project; reloadProject: () => Promise<void>; children: ReactNode }) {
  const { data: region } = useApi<Region>('/region');
  const listeners = useRef(new Set<Listener>());
  const live = useLive(project.id, (event) => {
    for (const listener of listeners.current) listener(event);
  });
  const subscribe = useCallback((listener: Listener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);
  return <ProjectContext.Provider value={{ project, reloadProject, live, region, subscribe }}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const value = useContext(ProjectContext);
  if (!value) throw new Error('useProject must be used inside ProjectProvider');
  return value;
}
