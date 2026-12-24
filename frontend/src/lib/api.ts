'use client';

import { useSession } from './session';
import type { AuthResult, DemoSession } from './types';

/** Same-origin prefix; Next rewrites /api/* to the gateway. */
export const API_PREFIX = '/api';
/** Direct gateway URL, used only for the live stream (proxies may buffer SSE). */
export const STREAM_BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');

const DEFAULT_TIMEOUT_MS = 20_000;
const DEMO_FLAG = 'pb_demo';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface Envelope<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string | string[] };
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  let body: Envelope<T> | null = null;
  try {
    body = (await res.json()) as Envelope<T>;
  } catch {
    body = null;
  }
  if (!res.ok || !body?.success) {
    const raw = body?.error?.message;
    const message = Array.isArray(raw) ? raw.join('. ') : raw ?? (res.status >= 500 ? 'The service is not responding. Try again in a moment.' : `Request failed (${res.status})`);
    const retry = Number(res.headers.get('retry-after'));
    throw new ApiError(res.status, body?.error?.code ?? `HTTP_${res.status}`, message, Number.isFinite(retry) && retry > 0 ? retry : null);
  }
  return body.data as T;
}

let refreshing: Promise<boolean> | null = null;

/** Exchanges the refresh cookie (or re-opens a demo session) for a new access token. */
export async function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        if (typeof window !== 'undefined' && sessionStorage.getItem(DEMO_FLAG)) {
          const demo = await startDemoSession();
          return Boolean(demo);
        }
        const res = await fetch(`${API_PREFIX}/auth/refresh`, { method: 'POST', credentials: 'include' });
        const data = await parse<AuthResult>(res);
        useSession.getState().set(data.user, data.accessToken);
        return true;
      } catch (error) {
        // A network blip or a restarting server must not sign the user out.
        const rejected = error instanceof ApiError && (error.status === 401 || error.status === 403);
        if (rejected || useSession.getState().status !== 'authenticated') useSession.getState().clear();
        return false;
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  timeoutMs?: number;
  auth?: boolean;
  signal?: AbortSignal;
}

/** Calls the API. Retries once after refreshing the session on 401. */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, timeoutMs = DEFAULT_TIMEOUT_MS, auth = true } = options;
  const send = async (): Promise<Response> => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const token = useSession.getState().accessToken;
    if (auth && token) headers.Authorization = `Bearer ${token}`;
    const signals = [AbortSignal.timeout(timeoutMs), ...(options.signal ? [options.signal] : [])];
    try {
      return await fetch(`${API_PREFIX}${path}`, {
        method,
        headers,
        credentials: 'include',
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new ApiError(0, 'TIMEOUT', 'The request took too long. The services may still be waking up.');
      }
      throw new ApiError(0, 'NETWORK', 'Could not reach PulseBoard. Check your connection and try again.');
    }
  };

  let res = await send();
  if (res.status === 401 && auth && path !== '/auth/refresh') {
    if (await refreshSession()) res = await send();
  }
  return parse<T>(res);
}

/** Opens a read-only demo session (no account needed). */
export async function startDemoSession(): Promise<DemoSession> {
  const res = await fetch(`${API_PREFIX}/demo/session`, { method: 'POST', credentials: 'include' });
  const data = await parse<DemoSession>(res);
  sessionStorage.setItem(DEMO_FLAG, data.projectId);
  useSession.getState().set(data.user, data.accessToken);
  return data;
}

/** Signs in with email and password. */
export async function login(email: string, password: string): Promise<AuthResult> {
  sessionStorage.removeItem(DEMO_FLAG);
  const data = await api<AuthResult>('/auth/login', { method: 'POST', body: { email, password }, auth: false });
  useSession.getState().set(data.user, data.accessToken);
  return data;
}

/** Creates an account and signs in. */
export async function register(name: string, email: string, password: string): Promise<AuthResult> {
  sessionStorage.removeItem(DEMO_FLAG);
  const data = await api<AuthResult>('/auth/register', { method: 'POST', body: { name, email, password }, auth: false });
  useSession.getState().set(data.user, data.accessToken);
  return data;
}

/** Ends the session (also leaves the demo). */
export async function logout(): Promise<void> {
  const wasDemo = Boolean(sessionStorage.getItem(DEMO_FLAG));
  sessionStorage.removeItem(DEMO_FLAG);
  if (!wasDemo) await api<void>('/auth/logout', { method: 'POST' }).catch(() => undefined);
  useSession.getState().clear();
}
