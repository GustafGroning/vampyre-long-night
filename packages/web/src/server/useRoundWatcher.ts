/**
 * Håller koll på när ronden byts (P6): frågar servern med jämna mellanrum och när
 * fliken blir synlig igen. `onChange` anropas när rond eller fas skiljer sig från
 * det skärmen laddades med. `onStatus` får varje svar, så att rondraden kan visa
 * ny deadline eller att ronden stängts (RT7) utan att skärmen laddas om.
 */
import { useEffect, useRef } from 'react';
import type { StatusResponse } from '@vampyre/server/api';
import type { ApiClient } from './apiClient';

export const ROUND_POLL_MS = 30_000;

type RoundKey = Pick<StatusResponse, 'round' | 'phase'>;

export function isNewRound(loaded: RoundKey, now: StatusResponse): boolean {
  return now.round !== loaded.round || now.phase !== loaded.phase;
}

export function useRoundWatcher(
  api: ApiClient,
  campaignId: string,
  loaded: RoundKey,
  onChange: () => void,
  opts: { intervalMs?: number; onStatus?: (s: StatusResponse) => void } = {},
): void {
  const cb = useRef(onChange);
  cb.current = onChange;
  const status = useRef(opts.onStatus);
  status.current = opts.onStatus;
  const intervalMs = opts.intervalMs ?? ROUND_POLL_MS;
  useEffect(() => {
    let stopped = false;
    const check = async () => {
      try {
        const s = await api.call({ op: 'status', campaignId });
        if (stopped) return;
        status.current?.(s);
        if (isNewRound(loaded, s)) cb.current();
      } catch {
        // Nätfel: försök igen vid nästa tick.
      }
    };
    const id = setInterval(check, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [api, campaignId, loaded.round, loaded.phase, intervalMs]);
}
