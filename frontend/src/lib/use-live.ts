'use client';

import { useEffect, useRef, useState } from 'react';
import { api, STREAM_BASE } from './api';
import type { LiveEvent } from './types';

export type LiveState = 'connecting' | 'live' | 'reconnecting' | 'offline';

/**
 * Subscribes to a project's live stream (Server-Sent Events). A short-lived
 * stream token is fetched first because EventSource cannot send headers.
 * Reconnects with backoff and a fresh token.
 */
export function useLive(projectId: string | null, onEvent: (event: LiveEvent) => void): LiveState {
  const [state, setState] = useState<LiveState>('connecting');
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    if (!projectId) return;
    let source: EventSource | null = null;
    let closed = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const connect = async (): Promise<void> => {
      try {
        const { token } = await api<{ token: string }>(`/projects/${projectId}/live/token`);
        if (closed) return;
        source = new EventSource(`${STREAM_BASE}/projects/${projectId}/live/stream?token=${encodeURIComponent(token)}`);
        source.addEventListener('ready', () => {
          attempt = 0;
          setState('live');
        });
        source.onmessage = (message: MessageEvent<string>) => {
          try {
            handler.current(JSON.parse(message.data) as LiveEvent);
          } catch {
            // Ignore malformed frames.
          }
        };
        source.onerror = () => {
          source?.close();
          scheduleReconnect();
        };
      } catch {
        scheduleReconnect();
      }
    };

    const scheduleReconnect = (): void => {
      if (closed) return;
      attempt += 1;
      setState(attempt > 6 ? 'offline' : 'reconnecting');
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5));
      retryTimer = setTimeout(() => void connect(), delay);
    };

    setState('connecting');
    void connect();
    return () => {
      closed = true;
      clearTimeout(retryTimer);
      source?.close();
    };
  }, [projectId]);

  return state;
}
