'use client';

import { useEffect } from 'react';

/** Names the browser tab after the current view, e.g. "Logs · PulseBoard". */
export function useTitle(title: string | null | undefined): void {
  useEffect(() => {
    if (title) document.title = `${title} · PulseBoard`;
  }, [title]);
}
