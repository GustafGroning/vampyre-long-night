/**
 * Strider (G8). Motorn har bara stridens skelett (effektsteg 3), så inga strider
 * uppstår än. Fliken visar strider i state och det som pausar rondens upplösning.
 */
import type { GmCombatSummary } from '@vampyre/engine';
import type { GmInterrupt } from '@vampyre/server/api';
import { prettyKey } from './format';

export function CombatsTab({ combats, interrupts }: { combats: GmCombatSummary[]; interrupts: GmInterrupt[] }) {
  return (
    <div className="gm-card">
      <h3>Combats</h3>
      {combats.length === 0 && interrupts.length === 0 && (
        <p>
          No combats. Combat is not built in the engine yet (Attack!, Fight for control and the other combat actions do
          nothing so far). When it is, every combat shows up here step by step.
        </p>
      )}
      {interrupts.length > 0 && (
        <>
          <h4>Waiting in this round</h4>
          <ul>
            {interrupts.map((i) => (
              <li key={i.id}>{i.text}</li>
            ))}
          </ul>
        </>
      )}
      {combats.map((c) => (
        <section key={c.combatId} aria-label={`Combat ${c.combatId}`} className="gm-combat">
          <h4>
            {c.attacker} vs {c.defender} in {c.city} (round {c.round})
          </h4>
          <p>
            Step: {prettyKey(c.step)}. Presses: {c.pressCount}. {c.outcome ?? 'Not decided'}.
          </p>
          {c.rolls.length > 0 && (
            <ol>
              {c.rolls.map((r, i) => (
                <li key={i}>
                  Attacker {r.attacker.join(', ')} vs defender {r.defender.join(', ')}
                </li>
              ))}
            </ol>
          )}
        </section>
      ))}
    </div>
  );
}
