import type { ClanSummary, VampireSummary } from '../screen/model';

/** Klanens boon och curse med regeltext. Används också i byggformuläret. */
export function ClanTraits({ clan }: { clan: ClanSummary }) {
  return (
    <dl className="clan-traits" aria-label={`${clan.name} boon and curse`}>
      <div>
        <dt>Boon: {clan.boon.name}</dt>
        <dd>{clan.boon.text}</dd>
      </div>
      <div>
        <dt>Curse: {clan.curse.name}</dt>
        <dd>{clan.curse.text}</dd>
      </div>
    </dl>
  );
}

export function VampirePanel({ vampire }: { vampire: VampireSummary }) {
  const s = vampire.stats;
  return (
    <section className="vampire-panel" aria-label="Your vampire">
      <h2 className="vampire-name">{vampire.name}</h2>
      {vampire.titleLabel && <p className="vampire-title">{vampire.titleLabel}</p>}
      <dl className="vampire-stats">
        <div title="Strength">
          <dt>💪<span className="sr-only">Strength</span></dt>
          <dd data-testid="stat-strength">{s.strength}</dd>
        </div>
        <div title="Stealth">
          <dt>🕵<span className="sr-only">Stealth</span></dt>
          <dd data-testid="stat-stealth">{s.stealth}</dd>
        </div>
        <div title="Intercept">
          <dt>👁<span className="sr-only">Intercept</span></dt>
          <dd data-testid="stat-intercept">{s.intercept}</dd>
        </div>
      </dl>
      <ClanTraits clan={vampire.clan} />
      <p className="vampire-exp" data-testid="vampire-exp" title="Spend EXP with the Grow in Power action (50 blood per EXP)">
        EXP spent: {vampire.exp.spent} / {vampire.exp.cap}
      </p>
      {vampire.disciplines.length > 0 && (
        <p className="vampire-disciplines" aria-label="Disciplines">
          {vampire.disciplines.map((d) => (d.mastered ? `${d.name} (M)` : d.name)).join(', ')}
        </p>
      )}
    </section>
  );
}
