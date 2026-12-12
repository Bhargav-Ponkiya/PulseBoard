'use client';

import { create } from 'zustand';
import type { User } from './types';

interface SessionState {
  user: User | null;
  accessToken: string | null;
  /** 'unknown' until the first refresh attempt finishes. */
  status: 'unknown' | 'authenticated' | 'anonymous';
  set: (user: User, accessToken: string) => void;
  setToken: (accessToken: string) => void;
  clear: () => void;
}

/** In-memory session. The refresh token lives in an httpOnly cookie, never in JS. */
export const useSession = create<SessionState>((set) => ({
  user: null,
  accessToken: null,
  status: 'unknown',
  set: (user, accessToken) => set({ user, accessToken, status: 'authenticated' }),
  setToken: (accessToken) => set({ accessToken }),
  clear: () => set({ user: null, accessToken: null, status: 'anonymous' }),
}));
