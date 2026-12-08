/**
 * Grow in Power (gd:1167): köpen i entryn genomförs när aktionen löses (E34–E37).
 *
 * Köpen kontrolleras igen mot vampyrens faktiska state, i ordning. Går något
 * köp inte att genomföra misslyckas hela aktionen och blood återbetalas (C11),
 * så att spelaren aldrig betalar för en uppgradering den inte får (E36).
 */
import {
  applyPurchase,
  expSource,
  growPurchases,
  levelUpStatus,
  purchaseProblem,
  purchasesExp,
} from '../characters/levelUp.js';
import { requiresBoundDiscipline } from '../content/artifacts.js';
import type { ActionContext, ActionOutcome } from '../round/actions.js';
import type { Json } from '../round/types.js';
import type { ArtifactId } from '../state/ids.js';
import type { Artifact, Mutable, StatModifier } from '../state/types.js';
import { fail, ok } from './util.js';

export const growInPower = (ctx: ActionContext): ActionOutcome => {
  const { content, player } = ctx;
  const { purchases, complete } = growPurchases(ctx.entry.action.params);
  if (!complete || purchases.length === 0) return fail('No upgrades chosen');

  let s = levelUpStatus(player, content);
  for (const p of purchases) {
    const problem = purchaseProblem(s, content, p);
    if (problem !== null) return fail(problem);
    s = applyPurchase(s, content, p);
  }

  // My treasure: dras ur poolen (samma pool som startartefakterna, K14).
  const treasures = purchases.filter((p) => p.upgrade === 'my_treasure').length;
  const pool = Object.values(ctx.state.artifacts)
    .filter((a) => a.holder.kind === 'pool' && !requiresBoundDiscipline(a.definition))
    .map((a) => a.id)
    .sort();
  if (treasures > pool.length) return fail('There are no artifacts left to draw');
  const drawn: ArtifactId[] = ctx.rng.shuffle(pool).slice(0, treasures);

  // Genomför.
  const exp = purchasesExp(content, purchases);
  player.exp = { ...player.exp, spentTotal: player.exp.spentTotal + exp };
  player.disciplines = s.disciplines;
  for (const p of purchases) {
    const def = content.expUpgrades[p.upgrade];
    if (def.stat === null) continue;
    const source = expSource(p.upgrade);
    const i = player.modifiers.findIndex((m) => m.source === source && m.stat === def.stat!.stat && m.expiresAfterRound === null);
    if (i >= 0) {
      const m = player.modifiers[i]!;
      player.modifiers[i] = { ...m, amount: m.amount + 1 } as StatModifier;
    } else {
      player.modifiers.push({ stat: def.stat.stat, amount: 1, source, expiresAfterRound: null });
    }
  }
  for (const id of drawn) {
    (ctx.state.artifacts[id] as Mutable<Artifact>).holder = { kind: 'player', id: player.id };
  }

  const bought: Json[] = purchases.map((p) => ({
    upgrade: p.upgrade,
    ...('discipline' in p ? { discipline: p.discipline } : {}),
  }));
  ctx.emit('exp_spent', {
    upgrades: bought,
    exp,
    spentTotal: player.exp.spentTotal,
    artifacts: drawn.map((id) => ({ artifactId: id, definition: ctx.state.artifacts[id]!.definition })),
  });
  return ok();
};
