import { useState } from 'react';
import type { CityEntry, CityStat, FactionKey } from '../screen/model';

const FACTION_LABEL: Record<FactionKey, string> = { camarilla: 'Camarilla', anarch: 'Anarch', sabbat: 'Sabbat' };

function statLabel(s: CityStat): string {
  const value = s.max === null ? String(s.value) : `${s.value} / ${s.max}`;
  if (s.value === s.base) return value;
  const diff = s.value - s.base;
  return `${value} (${diff > 0 ? '+' : ''}${diff} this round)`;
}

export function controllerLabel(c: CityEntry): string {
  if (!c.controller) return 'No controller';
  const faction = c.controller.faction ? ` (${FACTION_LABEL[c.controller.faction]})` : '';
  return `${c.controller.name}${faction}`;
}

/**
 * Cities-fliken: alla städer och deras värden. Spelarens egna städer står
 * först, med inkomsten och det spelaren såg där förra ronden.
 */
export function CitiesTab({ cities }: { cities: CityEntry[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const current = cities.find((c) => c.id === selected) ?? null;
  const own = cities.filter((c) => c.yours);
  const income = own.reduce((s, c) => s + (c.income ?? 0), 0);

  return (
    <section className="cities-tab" aria-label="Cities">
      <div className="city-list-wrap">
        <h2>Cities</h2>
        <p className="city-hint" data-testid="city-income-summary">
          {own.length === 0
            ? 'You control no cities.'
            : `Your cities give you ${income} Blood at the start of next round, minus any Bleeds in them this round.`}
        </p>
        <ul className="city-list">
          {cities.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={['city-row', c.yours ? 'own' : '', c.id === selected ? 'selected' : ''].filter(Boolean).join(' ')}
                aria-pressed={c.id === selected}
                data-testid={`city-row-${c.id}`}
                onClick={() => setSelected(c.id === selected ? null : c.id)}
              >
                <span className="city-name">{c.name}</span>
                <span className="city-controller">
                  {controllerLabel(c)}
                  {c.contested ? ' · Contested' : ''}
                </span>
                <span className="city-flow">{c.stats.bloodFlow.value} Blood flow</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {current && (
        <article className="city-details-panel" aria-label={`${current.name} details`}>
          <header>
            <h3>{current.name}</h3>
            <button type="button" className="link-button" onClick={() => setSelected(null)}>
              Close
            </button>
          </header>
          <CityDetails city={current} />
        </article>
      )}
    </section>
  );
}

/** Stadens värden och det spelaren vet om den. Används i fliken och i kartans dialog. */
export function CityDetails({ city: c }: { city: CityEntry }) {
  return (
    <div className="city-details" data-testid={`city-details-${c.id}`}>
      <dl className="city-facts">
        <dt>Controller</dt>
        <dd>{controllerLabel(c)}</dd>
        {c.contested && (
          <>
            <dt>Contested by</dt>
            <dd>{c.contestants.join(', ')} (no one gets its blood flow)</dd>
          </>
        )}
        <dt>Stability</dt>
        <dd>{statLabel(c.stats.stability)}</dd>
        <dt>Blood flow</dt>
        <dd>{statLabel(c.stats.bloodFlow)}</dd>
        <dt>Masquerade status</dt>
        <dd>{statLabel(c.stats.masquerade)}</dd>
        <dt>Intercept</dt>
        <dd>{statLabel(c.stats.intercept)}</dd>
        {c.influence > 0 && (
          <>
            <dt>Influence</dt>
            <dd>{c.influence}</dd>
          </>
        )}
        {c.revoltCounters > 0 && (
          <>
            <dt>Revolt counters</dt>
            <dd>{c.revoltCounters}</dd>
          </>
        )}
        <dt>Problems</dt>
        <dd>{c.problems.length ? c.problems.join(', ') : 'None'}</dd>
        <dt>Specials</dt>
        <dd>{c.specials.length ? c.specials.join(', ') : 'None'}</dd>
        {c.sabbatBase && (
          <>
            <dt>Sabbat</dt>
            <dd data-testid="city-sabbat-base">{c.sabbatBase}</dd>
          </>
        )}
        {c.masqueradeViolation && (
          <>
            <dt>Masquerade</dt>
            <dd>Masquerade violation!</dd>
          </>
        )}
        <dt>Adjacent</dt>
        <dd>{c.adjacent.join(', ')}</dd>
        {c.port && (
          <>
            <dt>Port</dt>
            <dd>{c.seaRegions.join(', ')}</dd>
          </>
        )}
      </dl>
      {c.yours && (
        <section className="city-yours" aria-label="Your city">
          <h4>Your city</h4>
          <p data-testid={`city-income-${c.id}`}>
            {c.contested
              ? 'Contested: you get no blood flow from it while it is contested.'
              : `Income at the start of next round: ${c.income} Blood, minus any Bleeds in it this round.`}
          </p>
          {c.incomeLastRound !== null && <p>Last round it gave you {c.incomeLastRound} Blood.</p>}
          <p className="city-hint">
            You learn of actions in or against this city with stealth up to its intercept ({c.stats.intercept.value}).
          </p>
        </section>
      )}
      <section className="city-seen" aria-label="Seen last round">
        <h4>Seen here last round</h4>
        {c.seenLastRound.length === 0 ? (
          <p className="city-hint">Nothing you know of.</p>
        ) : (
          <ul data-testid={`city-seen-${c.id}`}>
            {c.seenLastRound.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
