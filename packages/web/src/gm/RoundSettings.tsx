/**
 * Kampanjens rondinställningar (RT2): automatisk upplösning vid deadline och
 * rondlängden som nästa rond får. Läser och sparar `gm_round_settings`.
 */
import { useEffect, useState } from 'react';
import type { RoundSettings as Settings } from '@vampyre/server/api';
import type { ApiClient } from '../server/apiClient';
import { message } from './format';

export function RoundSettings({
  api,
  campaignId,
  onLoaded,
}: {
  api: ApiClient;
  campaignId: string;
  /** Rondens granskning använder rondlängden som förval för ny deadline. */
  onLoaded?: (s: Settings) => void;
}) {
  const [saved, setSaved] = useState<Settings | null>(null);
  const [auto, setAuto] = useState(true);
  const [hoursText, setHoursText] = useState('72');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const show = (s: Settings) => {
    setSaved(s);
    setAuto(s.autoResolve);
    setHoursText(String(s.roundHours));
    onLoaded?.(s);
  };

  useEffect(() => {
    let stale = false;
    api
      .call({ op: 'gm_round_settings', campaignId })
      .then((s) => {
        if (!stale) show(s);
      })
      .catch((e: unknown) => {
        if (!stale) setError(message(e));
      });
    return () => {
      stale = true;
    };
    // Bara vid ny kampanj; show ändras inte på ett sätt som spelar roll.
  }, [api, campaignId]);

  const hours = Number(hoursText);
  const hoursOk = Number.isInteger(hours) && hours >= 1 && hours <= 1440;
  const changed = saved !== null && (auto !== saved.autoResolve || hours !== saved.roundHours);

  return (
    <section aria-label="Round settings" className="gm-card">
      <h3>Round settings</h3>
      {!saved && !error && <p>Loading…</p>}
      {saved && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            setDone(false);
            try {
              show(await api.call({ op: 'gm_round_settings', campaignId, autoResolve: auto, roundHours: hours }));
              setDone(true);
            } catch (err) {
              setError(message(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Resolve automatically
          </label>
          <p className="gm-muted">
            {auto
              ? 'The round resolves by itself at the deadline, or as soon as every player has locked their list. Your strikes and corrections from a review still apply. If they do not add up, or a combat pauses the round, it waits for you.'
              : 'Nothing happens at the deadline: players can no longer submit, and you close, review and approve the round yourself.'}
          </p>
          <label>
            Round length in hours
            <input type="number" min={1} max={1440} value={hoursText} onChange={(e) => setHoursText(e.target.value)} />
          </label>
          <p className="gm-muted">Each new round gets this much time. It does not change the current deadline.</p>
          <button type="submit" disabled={busy || !hoursOk || !changed}>
            Save round settings
          </button>
          {done && !changed && <span role="status"> Saved.</span>}
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
