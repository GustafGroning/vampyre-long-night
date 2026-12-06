/**
 * Inner Circle: titelns aktioner och VP (Long Night 2.0, "Only inner circle
 * members can perform the following actions" och VP-avsnittet "Inner circle").
 *
 * - Bottomless Wealth ligger i effects/index.ts (inkomst 250, steg 1).
 * - Reward Loyalty: Prince +1 royal privilege direkt, Justicar +50 blood i fas 5c (IC1).
 * - Fifth Tradition: utföraren ser resten av ronden det som stadens och
 *   grannstädernas controllers ser via stadens intercept (IC2).
 * - Punish Treason: målet tappar 25 blood i fas 4b, högst en gång per rond (IC3).
 * - Pardon: blood hunten tas bort i fas 4b (IC4).
 * - +3 VP i början av rond 2, 4, 6 och 8 (M20, IC5).
 *
 * Beslut IC1–IC6 i docs/decisions/effects.md, avsnittet "Inner Circle".
 */
import type { ActionContext, ActionOutcome } from '../round/actions.js';
import type { PhaseContext } from '../round/resolve.js';
import type { Json } from '../round/types.js';
import type { CityId, PlayerId } from '../state/ids.js';
import { compareIds, sortedIds } from '../state/json.js';
import { apparentFaction, apparentTitle, citySect } from '../state/queries.js';
import type { GameState, Player } from '../state/types.js';
import { pendingIncome } from './blood.js';
import { fail, ok, strArg } from './util.js';

type Scratch = { [key: string]: Json };

const state = (ctx: ActionContext): GameState => ctx.state as GameState;

/** Målet i `params.target`, om det finns och inte är bränt. */
function targetPlayer(ctx: ActionContext): Player | null {
  const id = strArg(ctx, 'target');
  const p = id !== null ? ctx.state.players[id as PlayerId] : undefined;
  return p && p.status !== 'burned' ? (p as Player) : null;
}

// ---------------------------------------------------------------------------
// Reward Loyalty (IC1)

export const REWARD_LOYALTY_BLOOD = 50;

/**
 * Reward Loyalty: en Prince får 1 royal privilege, en Justicar 50 blood (fas 5c).
 * Titeln läses som omvärlden ser den, så en dold Archbishop förklädd till Prince
 * belönas som en Prince (inget avslöjas). Målet får veta vad det fick, inte av vem.
 */
export const rewardLoyalty = (ctx: ActionContext): ActionOutcome => {
  const target = targetPlayer(ctx);
  if (!target || target.id === ctx.player.id) return fail('Unknown vampire');
  const title = apparentTitle(target);
  const audience = { kind: 'players' as const, ids: [target.id] };
  if (title === 'prince') {
    ctx.state.players[target.id]!.royalPrivileges += 1;
    ctx.emit('loyalty_rewarded', { target: target.id, royalPrivileges: 1 });
    ctx.notify('loyalty_reward_received', { royalPrivileges: 1 }, audience);
    return ok();
  }
  if (title === 'justicar') {
    pendingIncome(ctx.scratch, target.id).other.push({ amount: REWARD_LOYALTY_BLOOD, source: 'reward_loyalty' });
    ctx.emit('loyalty_rewarded', { target: target.id, blood: REWARD_LOYALTY_BLOOD });
    ctx.notify('loyalty_reward_received', { blood: REWARD_LOYALTY_BLOOD }, audience);
    return ok();
  }
  return fail('The target is not a Prince or Justicar');
};

// ---------------------------------------------------------------------------
// Fifth Tradition (IC2)

/** Fifth Tradition per spelare: städerna hen ser som en Prince resten av ronden. */
export function fifthTraditionWatchers(scratch: Scratch): Record<string, CityId[]> {
  return (scratch.fifthTradition ?? {}) as unknown as Record<string, CityId[]>;
}

/**
 * Fifth Tradition: står utföraren i en Camarilla-stad ser hen resten av ronden
 * allt som controllern av den staden och av varje angränsande Camarilla-stad ser
 * via stadens intercept (observationen i view/audience.ts, `cityWatchers`).
 */
export const fifthTradition = (ctx: ActionContext): ActionOutcome => {
  const city = ctx.player.location;
  if (city === null) return fail('The vampire is not in any city');
  const s = state(ctx);
  if (citySect(s, city) !== 'camarilla') return fail('The vampire is not in a Camarilla city');
  const cities = [city, ...ctx.state.cities[city]!.adjacent.filter((c) => citySect(s, c) === 'camarilla')].sort(compareIds);
  const all = (ctx.scratch.fifthTradition ??= {}) as Record<string, Json>;
  const prev = (all[ctx.player.id] ?? []) as CityId[];
  all[ctx.player.id] = [...new Set([...prev, ...cities])].sort(compareIds);
  ctx.emit('fifth_tradition', { cities: [...cities] });
  return ok();
};

// ---------------------------------------------------------------------------
// Punish Treason (IC3) och Pardon (IC4): verkställs i fas 4b

export const PUNISH_TREASON_BLOOD = 25;

/** Punish Treason: målet (skenbart Camarilla) tappar 25 blood i slutet av ronden. */
export const punishTreason = (ctx: ActionContext): ActionOutcome => {
  const target = targetPlayer(ctx);
  if (!target || target.id === ctx.player.id) return fail('Unknown vampire');
  if (apparentFaction(target) !== 'camarilla') return fail('The target is not a Camarilla vampire');
  const list = (ctx.scratch.punishTreason ??= []) as PlayerId[];
  if (!list.includes(target.id)) list.push(target.id);
  ctx.emit('treason_punished', { target: target.id, blood: PUNISH_TREASON_BLOOD });
  return ok();
};

/** Pardon: målets blood hunt tas bort i slutet av ronden. */
export const pardon = (ctx: ActionContext): ActionOutcome => {
  const target = targetPlayer(ctx);
  if (!target) return fail('Unknown vampire');
  if (target.bloodHunt === null) return fail('The target has no blood hunt');
  const list = (ctx.scratch.pardon ??= []) as PlayerId[];
  if (!list.includes(target.id)) list.push(target.id);
  ctx.emit('pardon_granted', { target: target.id });
  return ok();
};

/**
 * Fas 4b: Punish Treason (en gång per mål och rond, blood stannar vid 0) och
 * Pardon. Målet får veta att det straffats, inte av vem. En avbruten blood hunt
 * är publik, liksom själva Pardon (Can't be hidden).
 */
export function innerCircleEndOfRound(ctx: PhaseContext): void {
  const scratch = ctx.resolution.scratch;
  for (const pid of [...((scratch.punishTreason ?? []) as PlayerId[])].sort(compareIds)) {
    const p = ctx.state.players[pid];
    if (!p || p.status === 'burned') continue;
    const lost = Math.min(PUNISH_TREASON_BLOOD, p.blood);
    p.blood -= lost;
    ctx.emit('treason_penalty', { blood: lost }, pid);
  }
  for (const pid of [...((scratch.pardon ?? []) as PlayerId[])].sort(compareIds)) {
    const p = ctx.state.players[pid];
    if (!p || p.bloodHunt === null) continue;
    p.bloodHunt = null;
    ctx.emit('blood_hunt_cancelled', { playerId: pid, by: 'pardon' }, undefined, { kind: 'public' });
  }
}

// ---------------------------------------------------------------------------
// VP (IC5)

export const INNER_CIRCLE_ROUND_VP = 3;

/** Fas 2c: +3 VP till varje Inner Circle-medlem i början av varje jämn rond (M20). */
export function innerCircleRoundVp(ctx: PhaseContext): void {
  const round = ctx.state.round;
  if (round % 2 !== 0) return;
  for (const pid of sortedIds(ctx.state.players)) {
    const p = ctx.state.players[pid]!;
    if (p.status === 'burned' || p.title !== 'inner_circle') continue;
    p.vpLedger.push({ round, amount: INNER_CIRCLE_ROUND_VP, rule: 'title:inner_circle' });
    ctx.emit('vp_gained', { amount: INNER_CIRCLE_ROUND_VP, rule: 'title:inner_circle' }, pid);
  }
}
