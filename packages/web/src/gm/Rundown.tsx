/**
 * Genomgången av en rond (G5): varje spelares lista rad för rad, vad den
 * resulterade i och alla events. Används i granskningen och i historiken.
 */
import type { RoundRundown, RundownEntry, RundownEvent } from '@vampyre/engine';

const STATUS: Record<RundownEntry['status'], string> = {
  resolved: 'Resolved',
  failed: 'Failed',
  rejected: 'Rejected',
  awaiting: 'Waiting (combat)',
  not_reached: 'Not reached',
};

function EventList({ events }: { events: RundownEvent[] }) {
  if (events.length === 0) return null;
  return (
    <ul className="gm-events">
      {events.map((e) => (
        <li key={e.seq}>
          <span>{e.text}</span> <span className="gm-audience">Seen by: {e.audience}</span>
        </li>
      ))}
    </ul>
  );
}

export function Rundown({
  rundown,
  struck,
  onToggleStrike,
}: {
  rundown: RoundRundown;
  /** Strukna rader. Med `onToggleStrike` kan GM stryka och återställa rader. */
  struck?: ReadonlySet<string>;
  onToggleStrike?: (entryId: string) => void;
}) {
  return (
    <div className="gm-rundown">
      {rundown.players.map((p) => (
        <section key={p.playerId} className="gm-rundown-player" aria-label={`Actions of ${p.name}`}>
          <h4>
            {p.name}{' '}
            <span className="gm-muted">
              {p.submitted ? (p.locked ? 'Submitted' : 'Draft, not confirmed') : 'Nothing submitted'}
              {p.royalPrivilegesToSpend > 0 && `, ${p.royalPrivilegesToSpend} Royal Privilege(s)`}
              {Object.keys(p.votes).length > 0 &&
                `, votes: ${Object.entries(p.votes)
                  .map(([o, n]) => `${o} ${n}`)
                  .join(', ')}`}
            </span>
          </h4>
          {p.entries.length === 0 ? (
            <p className="gm-muted">No actions.</p>
          ) : (
            <ol className="gm-entries">
              {p.entries.map((e) => {
                const isStruck = struck?.has(e.entryId) ?? e.struck;
                return (
                  <li key={e.entryId} className={`gm-entry status-${e.status}${isStruck ? ' struck' : ''}`}>
                    <div className="gm-entry-head">
                      <strong>
                        {e.slot}. {e.actionName}
                      </strong>
                      {e.performer !== 'Vampire' && <span> by {e.performer}</span>}
                      {e.params.length > 0 && (
                        <span className="gm-muted"> ({e.params.map((x) => `${x.key}: ${x.value}`).join('; ')})</span>
                      )}
                      <span className="gm-entry-status">{STATUS[e.status]}</span>
                      {onToggleStrike && (
                        <button type="button" onClick={() => onToggleStrike(e.entryId)} aria-label={`${isStruck ? 'Restore' : 'Strike'} ${p.name} action ${e.slot}`}>
                          {isStruck ? 'Restore' : 'Strike'}
                        </button>
                      )}
                    </div>
                    {e.reason && <div className="gm-reason">Reason: {e.reason}</div>}
                    {e.refund > 0 && <div className="gm-muted">Refunded {e.refund} blood</div>}
                    <EventList events={e.events} />
                  </li>
                );
              })}
            </ol>
          )}
          {p.events.length > 0 && (
            <details>
              <summary>Other events for {p.name} ({p.events.length})</summary>
              <EventList events={p.events} />
            </details>
          )}
        </section>
      ))}
      {rundown.general.length > 0 && (
        <section aria-label="Round events">
          <h4>Round events</h4>
          <EventList events={rundown.general} />
        </section>
      )}
    </div>
  );
}
