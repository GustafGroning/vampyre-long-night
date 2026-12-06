/**
 * Vampiric Society för GM (G9–G10): rondens debatt med rösterna hittills, och
 * schemat där GM väljer en debatt ur biblioteket eller skriver en egen, för den
 * här ronden eller senare. Ronder utan schema får en lottad debatt (SOC3).
 */
import { useCallback, useEffect, useState } from 'react';
import type { GmDebateInput, GmDebateSummary, GmSocietyResponse } from '@vampyre/server/api';
import type { ApiClient } from '../server/apiClient';
import { DebateForm } from './DebateForm';
import { message } from './format';

function DebateCard({ d, totals }: { d: GmDebateSummary; totals?: Record<string, number> }) {
  return (
    <div className="gm-debate">
      <strong>{d.title}</strong>
      {d.custom ? <span className="gm-tag">Written by the GM</span> : !d.fromRulebook && <span className="gm-tag">Placeholder</span>}
      {d.text && <p>{d.text}</p>}
      <ul>
        {d.options.map((o) => (
          <li key={o.id}>
            <strong>{o.name}</strong>
            {totals && <span> — {totals[o.id] ?? 0} vote(s)</span>}
            {o.text && <div>{o.text}</div>}
            <ul className="gm-muted">
              {o.effectLines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GmSocietyTab({ api, campaignId }: { api: ApiClient; campaignId: string }) {
  const [data, setData] = useState<GmSocietyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [round, setRound] = useState<number | null>(null);
  const [choice, setChoice] = useState('');
  const [writing, setWriting] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api.call({ op: 'gm_society', campaignId });
      setData(d);
      setRound((r) => r ?? (d.round < d.maxRounds ? d.round + 1 : d.round));
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, [api, campaignId]);
  useEffect(() => {
    void load();
  }, [load]);

  const schedule = async (req: { templateKey?: string; debate?: GmDebateInput }) => {
    if (round === null) return;
    try {
      const res = await api.call({ op: 'gm_schedule_debate', campaignId, round, ...req });
      if (!res.ok) return setErrors(res.errors);
      setErrors([]);
      setWriting(false);
      setChoice('');
      await load();
    } catch (e) {
      setErrors([message(e)]);
    }
  };

  if (error && !data) return <p role="alert">{error}</p>;
  if (!data) return <p>Loading…</p>;
  const rounds = Array.from({ length: data.maxRounds - data.round + 1 }, (_, i) => data.round + i);
  const scheduled = data.schedule.find((s) => s.round === round);
  const currentLocked = round === data.round && data.windowStatus !== 'open';

  return (
    <div className="gm-society">
      <section className="gm-card" aria-label="This round's debate">
        <h3>Round {data.round} debate</h3>
        {data.current ? (
          <>
            <DebateCard d={data.current} totals={data.current.totals} />
            <h4>Votes so far</h4>
            {data.current.votes.length === 0 ? (
              <p className="gm-muted">Nobody has voted yet.</p>
            ) : (
              <ul>
                {data.current.votes.map((v) => (
                  <li key={v.playerId}>
                    {v.name}:{' '}
                    {Object.entries(v.votes)
                      .map(([o, n]) => `${data.current!.options.find((x) => x.id === o)?.name ?? o} ${n}`)
                      .join(', ')}
                  </li>
                ))}
              </ul>
            )}
            <p className="gm-muted">Votes are counted when the round is resolved. Votes a vampire does not have are dropped then.</p>
          </>
        ) : (
          <p>No debate this round.</p>
        )}
      </section>

      <section className="gm-card" aria-label="Schedule debates">
        <h3>Schedule debates</h3>
        <label>
          Round{' '}
          <select value={round ?? ''} onChange={(e) => (setRound(Number(e.target.value)), setErrors([]))}>
            {rounds.map((r) => (
              <option key={r} value={r}>
                Round {r}
                {r === data.round ? ' (now)' : ''}
                {data.schedule.some((s) => s.round === r) ? ' (scheduled)' : ''}
              </option>
            ))}
          </select>
        </label>
        {round === data.round && (
          <p className="gm-muted">Changing this round's debate replaces it for everyone. Votes already given for the old options are dropped.</p>
        )}
        {currentLocked ? (
          <p role="note">The round is under review. Reopen it to change its debate.</p>
        ) : (
          <>
            {scheduled ? (
              <>
                <DebateCard d={scheduled} />
                <button type="button" onClick={() => void schedule({})}>
                  Remove from schedule (draw at random)
                </button>
              </>
            ) : (
              <p className="gm-muted">Nothing scheduled: a debate from the library is drawn at random when the round opens.</p>
            )}
            {!writing && (
              <div className="gm-buttons">
                <label>
                  From the library{' '}
                  <select value={choice} onChange={(e) => setChoice(e.target.value)}>
                    <option value="">Choose a debate…</option>
                    {data.library.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" disabled={!choice} onClick={() => void schedule({ templateKey: choice })}>
                  Use for round {round}
                </button>
                <button type="button" onClick={() => setWriting(true)}>
                  Write a debate
                </button>
              </div>
            )}
            {choice && !writing && <DebateCard d={data.library.find((t) => t.key === choice)!} />}
            {writing && <DebateForm actions={data.actions} onSubmit={(d) => schedule({ debate: d })} onCancel={() => setWriting(false)} />}
          </>
        )}
        {errors.length > 0 && (
          <ul role="alert" className="gm-errors">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        {data.schedule.length > 0 && (
          <>
            <h4>Scheduled</h4>
            <ul>
              {data.schedule.map((s) => (
                <li key={s.round}>
                  Round {s.round}: {s.title}
                  {s.custom ? ' (written by the GM)' : ''}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {data.past.length > 0 && (
        <section className="gm-card" aria-label="Past debates">
          <h3>Past debates</h3>
          <ul>
            {data.past.map((p) => (
              <li key={p.round}>
                Round {p.round}: {p.title}. Winner: {p.winner ?? '—'} ({p.totals.map((t) => `${t.name} ${t.votes}`).join(', ')})
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
