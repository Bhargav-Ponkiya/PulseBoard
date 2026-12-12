'use client';

import { useEffect, useRef } from 'react';
import type { LiveEvent } from '@/lib/types';
import { useProject } from './project-context';

/** Runs a callback for each live event of the current project. */
export function useLiveEvent(handler: (event: LiveEvent) => void): void {
  const { subscribe } = useProject();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => subscribe((event) => ref.current(event)), [subscribe]);
}
