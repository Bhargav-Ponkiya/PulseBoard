'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';

export interface ApiState<T> {
  data: T | undefined;
  error: ApiError | null;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (update: (current: T | undefined) => T | undefined) => void;
}

/**
 * Loads one API resource. Keeps the previous data while reloading, so live
 * refreshes never flash a skeleton. `path` null means "not ready to load".
 */
export function useApi<T>(path: string | null, options: { refreshMs?: number } = {}): ApiState<T> {
  const [data, setDataState] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState<boolean>(path !== null);
  const current = useRef(path);
  current.current = path;

  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      const result = await api<T>(path);
      if (current.current === path) {
        setDataState(result);
        setError(null);
      }
    } catch (e) {
      if (current.current === path) setError(e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', 'Something went wrong.'));
    } finally {
      if (current.current === path) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    setDataState(undefined);
    void load();
  }, [load]);

  useEffect(() => {
    if (!options.refreshMs || !path) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, options.refreshMs);
    return () => clearInterval(timer);
  }, [load, options.refreshMs, path]);

  const setData = useCallback((update: (c: T | undefined) => T | undefined) => setDataState(update), []);
  return { data, error, loading, reload: load, setData };
}
