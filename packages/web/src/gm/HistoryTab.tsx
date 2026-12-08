/** Gamla ronder: hela genomgången för en löst rond (G5). */
import { useEffect, useState } from 'react';
import type { RoundRundown } from '@vampyre/engine';
import type { ApiClient } from '../server/apiClient';
import { message } from './format';
import { Rundown } from './Rundown';

export function HistoryTab({ api, campaignId, currentRound }: { api: ApiClient; campaignId: string; currentRound: number }) {
  const rounds = Array.from({ length: Math.max(0, currentRound - 1) }, (_, i) => currentRound - 1 - i);
  const [round, setRound] = useState<number | null>(rounds[0] ?? null);
  const [rundown, setRundown] = useState<RoundRundown | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (round === null) return;
    let live = true;
    setRundown(null);
    api
      .call({ op: 'gm_rundown', campaignId, round })
      .then((r) => live && (setRundown(r.rundown), setError(null)))
      .catch((e: unknown) => live && setError(message(e)));
    return () => {
      live = false;
    };
  }, [api, campaignId, round]);

  if (rounds.length === 0) return <p>No round has been resolved yet.</p>;
  return (
    <div className="gm-card">
      <label>
        Round{' '}
        <select value={round ?? ''} onChange={(e) => setRound(Number(e.target.value))}>
          {rounds.map((r) => (
            <option key={r} value={r}>
              Round {r}
            </option>
          ))}
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
      {!rundown && !error && <p>Loading…</p>}
      {rundown && <Rundown rundown={rundown} />}
    </div>
  );
}
