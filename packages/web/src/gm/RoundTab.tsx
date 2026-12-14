/**
 * Rondens granskning (G2–G6): stäng ronden, se hur den spelar ut, stryk rader och
 * rätta resultatet, öppna igen eller godkänn. Inget når spelarna förrän Approve.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GmAdjustment } from '@vampyre/engine';
import type { GmOverviewResponse, GmPreviewResponse, RoundReview } from '@vampyre/server/api';
import type { ApiClient } from '../server/apiClient';
import { CorrectionForm, describeAdjustment } from './Corrections';
import { STATUS_LABEL, formatTime, message, signed } from './format';
import { Rundown } from './Rundown';
import { RoundSettings } from './RoundSettings';

function BeforeAfter({ preview }: { preview: GmPreviewResponse }) {
  return (
    <table className="gm-table" aria-label="Before and after">
      <thead>
        <tr>
          <th>Vampire</th>
          <th>Blood</th>
          <th>VP</th>
          <th>Location</th>
          <th>Status</th>
          <th>Minions</th>
        </tr>
      </thead>
      <tbody>
        {preview.after.map((a) => {
          const b = preview.before.find((x) => x.playerId === a.playerId) ?? a;
          const delta = (x: number, y: number) => (x === y ? String(y) : `${x} → ${y} (${signed(y - x)})`);
          return (
            <tr key={a.playerId}>
              <td>{a.name}</td>
              <td>{delta(b.blood, a.blood)}</td>
              <td>{delta(b.vp, a.vp)}</td>
              <td>{b.locationName === a.locationName ? a.locationName : `${b.locationName ?? '—'} → ${a.locationName ?? '—'}`}</td>
              <td>{b.status === a.status ? a.status : `${b.status} → ${a.status}`}</td>
              <td>{b.minions.length === a.minions.length ? a.minions.length : `${b.minions.length} → ${a.minions.length}`}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function RoundTab({
  api,
  overview,
  onChanged,
}: {
  api: ApiClient;
  overview: GmOverviewResponse;
  /** Laddar om överblicken (status, spelare). */
  onChanged: () => Promise<void>;
}) {
  const campaignId = overview.campaignId;
  const status = overview.window.status;
  const reviewing = status === 'closed';
  const [preview, setPreview] = useState<GmPreviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hoursText, setHoursText] = useState('72');
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [autoResolve, setAutoResolve] = useState<boolean | null>(null);

  const loadPreview = useCallback(async () => {
    try {
      setPreview(await api.call({ op: 'gm_preview', campaignId }));
      setError(null);
    } catch (e) {
      setPreview(null);
      setError(message(e));
    }
  }, [api, campaignId]);

  useEffect(() => {
    if (overview.phase === 'submission') void loadPreview();
  }, [loadPreview, overview.phase, overview.round, status]);

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
      await onChanged();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      setConfirmApprove(false);
    }
  };

  const review: RoundReview = preview?.review ?? { struck: [], adjustments: [] };
  const struck = useMemo(() => new Set(review.struck), [review.struck]);
  const saveReview = (next: RoundReview) =>
    run(async () => {
      setPreview(await api.call({ op: 'gm_review_save', campaignId, review: next }));
    });

  const hours = Number(hoursText);
  const hoursOk = Number.isFinite(hours) && hours > 0 && hours <= 1440;
  const submitted = overview.players.filter((p) => p.submitted).length;
  const active = overview.players.filter((p) => p.status !== 'burned').length;

  if (overview.phase === 'finished') return <p>The campaign is over.</p>;

  return (
    <div className="gm-round">
      <section aria-label="Round status" className="gm-card">
        <h3>
          Round {overview.round} of {overview.maxRounds}: {STATUS_LABEL[status]}
        </h3>
        <p>
          Deadline {formatTime(overview.window.deadline)}. {submitted} of {active} vampires have submitted.
        </p>
        {status === 'open' && autoResolve === true && (
          <p role="note">
            The round resolves automatically at the deadline, or when every player has locked. Close it for review to stop
            that.
          </p>
        )}
        {reviewing && autoResolve === true && (
          <p role="note">
            While the round is closed for review it does not resolve automatically. If you reopen it, it resolves at the new
            deadline with your strikes and corrections.
          </p>
        )}
        {status === 'suspended' && (
          <p role="note">The resolution is paused by a combat. Combat is not built in the engine yet, so it cannot continue.</p>
        )}
        <div className="gm-buttons">
          {status === 'open' && (
            <button type="button" disabled={busy} onClick={() => run(() => api.call({ op: 'gm_close_round', campaignId }))}>
              Close for review
            </button>
          )}
          {reviewing && (
            <>
              <label>
                New deadline in hours
                <input type="number" min={1} max={1440} value={hoursText} onChange={(e) => setHoursText(e.target.value)} />
              </label>
              <button
                type="button"
                disabled={busy || !hoursOk}
                onClick={() => run(() => api.call({ op: 'gm_reopen_round', campaignId, deadlineHours: hours }))}
              >
                Reopen for players
              </button>
              {!confirmApprove ? (
                <button type="button" className="gm-primary" disabled={busy || !hoursOk || (preview?.reviewErrors.length ?? 0) > 0} onClick={() => setConfirmApprove(true)}>
                  Approve round {overview.round}
                </button>
              ) : (
                <span className="gm-confirm">
                  Approve and open round {overview.round + 1} with this deadline? Players will see the results.{' '}
                  <button
                    type="button"
                    className="gm-primary"
                    disabled={busy}
                    onClick={() => run(() => api.call({ op: 'gm_approve', campaignId, deadlineHours: hours }))}
                  >
                    Yes, approve
                  </button>{' '}
                  <button type="button" onClick={() => setConfirmApprove(false)}>
                    Cancel
                  </button>
                </span>
              )}
            </>
          )}
          <button type="button" disabled={busy} onClick={() => void loadPreview()}>
            Refresh preview
          </button>
        </div>
        {status === 'open' && (
          <p className="gm-muted">
            The preview shows how the round plays out with the lists as they are now. Close the round to strike actions and
            make corrections.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </section>

      <RoundSettings
        api={api}
        campaignId={campaignId}
        onLoaded={(s) => {
          setAutoResolve(s.autoResolve);
          setHoursText(String(s.roundHours));
        }}
      />

      {preview && (
        <>
          {reviewing && (
            <section aria-label="Corrections" className="gm-card">
              <h3>Corrections</h3>
              {preview.reviewErrors.length > 0 && (
                <ul role="alert" className="gm-errors">
                  {preview.reviewErrors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
              {review.adjustments.length === 0 ? (
                <p className="gm-muted">No corrections. Struck actions: {review.struck.length}.</p>
              ) : (
                <ul>
                  {review.adjustments.map((a, i) => (
                    <li key={i}>
                      {describeAdjustment(a, preview.after, preview.citiesAfter)}{' '}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => saveReview({ ...review, adjustments: review.adjustments.filter((_, j) => j !== i) })}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <CorrectionForm
                players={preview.after}
                cities={preview.citiesAfter}
                onAdd={(a: GmAdjustment) => void saveReview({ ...review, adjustments: [...review.adjustments, a] })}
              />
            </section>
          )}
          <section aria-label="Result" className="gm-card">
            <h3>{preview.outcome === 'suspended' ? 'Result so far (paused)' : 'Result after the round'}</h3>
            <BeforeAfter preview={preview} />
            {preview.interrupts.length > 0 && (
              <p role="note">
                Paused by: {preview.interrupts.map((i) => i.text).join(', ')}. See the Combats tab.
              </p>
            )}
          </section>
          <section aria-label="Rundown" className="gm-card">
            <h3>All actions in round {preview.round}</h3>
            <Rundown
              rundown={preview.rundown}
              struck={struck}
              {...(reviewing && !busy
                ? {
                    onToggleStrike: (id: string) =>
                      void saveReview({
                        ...review,
                        struck: struck.has(id) ? review.struck.filter((x) => x !== id) : [...review.struck, id],
                      }),
                  }
                : {})}
            />
          </section>
        </>
      )}
    </div>
  );
}
