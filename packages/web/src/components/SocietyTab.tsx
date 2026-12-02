import type { SocietyDebate, SocietyEffect, SocietyModel, VoteInfo } from '../screen/model';

export interface SocietyTabProps {
  society: SocietyModel;
  /** Rösterna i utkastet (skickas med listan vid Confirm). */
  votes: Record<string, number>;
  onVotesChange: (votes: Record<string, number>) => void;
  voteInfo: VoteInfo;
  /** Listan är inlämnad: rösterna går inte att ändra. */
  locked: boolean;
}

/**
 * Vampiric Society-fliken: rondens debatt med röstning, effekter från tidigare
 * debatter som gäller nu, och tidigare resultat (bara totalsiffror, inte vem som röstade på vad).
 */
export function SocietyTab({ society, votes, onVotesChange, voteInfo, locked }: SocietyTabProps) {
  return (
    <section className="society-tab" aria-label="Vampiric Society">
      <div className="society-main">
        <h2>Vampiric Society</h2>
        {society.current ? (
          <CurrentDebate
            debate={society.current}
            votes={votes}
            onVotesChange={onVotesChange}
            voteInfo={voteInfo}
            locked={locked}
          />
        ) : (
          <p className="society-hint">There is no debate this round.</p>
        )}
      </div>
      <div className="society-side">
        <ActiveEffects effects={society.effects} />
        <PastDebates debates={society.past} />
      </div>
    </section>
  );
}

function CurrentDebate({
  debate,
  votes,
  onVotesChange,
  voteInfo,
  locked,
}: { debate: SocietyDebate } & Omit<SocietyTabProps, 'society'>) {
  const remaining = voteInfo.available - voteInfo.used;
  const set = (id: string, n: number) => onVotesChange({ ...votes, [id]: Math.max(0, n) });
  return (
    <article className="debate current" aria-label={`Debate: ${debate.title}`}>
      <header>
        <h3>{debate.title}</h3>
        <span className="debate-round">Round {debate.round}</span>
      </header>
      {debate.text && <p className="debate-text">{debate.text}</p>}
      <p className={remaining < 0 ? 'vote-count over' : 'vote-count'} data-testid="vote-count">
        {voteInfo.used}/{voteInfo.available} votes cast
      </p>
      <p className="society-hint">
        {locked
          ? 'Your votes are submitted with your actions. Press Edit in the action panel to change them.'
          : 'Split your votes as you like. They are sent with your actions when you press Confirm actions. Buy Votes in your action list gives more votes. Only the totals are revealed, not who voted for what.'}
      </p>
      <ul className="debate-options">
        {debate.options.map((o) => {
          const n = votes[o.id] ?? 0;
          return (
            <li key={o.id} className="debate-option">
              <div className="option-head">
                <h4>{o.name}</h4>
                <div className="vote-stepper" role="group" aria-label={`Votes for ${o.name}`}>
                  <button type="button" aria-label={`Fewer votes for ${o.name}`} disabled={locked || n <= 0} onClick={() => set(o.id, n - 1)}>
                    −
                  </button>
                  <span data-testid={`votes-${o.id}`}>{n}</span>
                  <button type="button" aria-label={`More votes for ${o.name}`} disabled={locked || remaining <= 0} onClick={() => set(o.id, n + 1)}>
                    +
                  </button>
                </div>
              </div>
              <OptionBody text={o.text} lines={o.effectLines} />
            </li>
          );
        })}
      </ul>
    </article>
  );
}

function OptionBody({ text, lines }: { text: string; lines: string[] }) {
  return (
    <>
      <p className="option-text">{text}</p>
      {lines.length > 0 && (
        <ul className="effect-lines" aria-label="Effects">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function ActiveEffects({ effects }: { effects: SocietyEffect[] }) {
  return (
    <section className="society-effects" aria-label="Effects in play">
      <h3>Effects in play</h3>
      {effects.length === 0 ? (
        <p className="society-hint">No effects from earlier debates are in play.</p>
      ) : (
        <ul>
          {effects.map((e) => (
            <li key={e.id} className={e.active ? 'society-effect' : 'society-effect upcoming'}>
              <p>{e.text}</p>
              <p className="effect-meta">
                {e.duration}
                {e.active ? '' : ' (not yet in effect)'} · {e.source}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PastDebates({ debates }: { debates: SocietyDebate[] }) {
  return (
    <section className="society-past" aria-label="Earlier debates">
      <h3>Earlier debates</h3>
      {debates.length === 0 ? (
        <p className="society-hint">No debates have been decided yet.</p>
      ) : (
        debates.map((d) => (
          <details key={d.id} className="debate past">
            <summary>
              <span className="debate-round">Round {d.round}</span> {d.title}:{' '}
              <strong>{d.options.find((o) => o.winner)?.name ?? '?'}</strong>
            </summary>
            {d.text && <p className="debate-text">{d.text}</p>}
            <ul className="debate-options">
              {d.options.map((o) => (
                <li key={o.id} className={o.winner ? 'debate-option winner' : 'debate-option'}>
                  <div className="option-head">
                    <h4>
                      {o.name}
                      {o.winner ? ' (won)' : ''}
                    </h4>
                    <span className="option-votes" data-testid={`result-${d.id}-${o.id}`}>
                      {o.votes} {o.votes === 1 ? 'vote' : 'votes'}
                      {d.myVotes[o.id] ? ` (yours: ${d.myVotes[o.id]})` : ''}
                    </span>
                  </div>
                  <OptionBody text={o.text} lines={o.effectLines} />
                </li>
              ))}
            </ul>
          </details>
        ))
      )}
    </section>
  );
}
