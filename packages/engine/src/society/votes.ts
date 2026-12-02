/** Röster i rondens debatt: hur många spelaren har och om en röstfördelning är giltig. */
import type { City, GameState, Player } from '../state/types.js';
import type { Content } from '../content/index.js';
import { baseSocietyVotes } from '../state/queries.js';
import { sortedValues } from '../state/json.js';
import type { SubmittedAction } from '../round/types.js';

/** Blood per köpt röst (Buy votes: "For every 10 blood spent … gain +1 vote"). */
export const BLOOD_PER_VOTE = 10;

/** Röstfördelning: alternativets id -> antal röster. */
export type VoteAllocation = Readonly<Record<string, number>>;

/** Elysium-specials i städer spelaren kontrollerar: +1 röst var. */
export function elysiumVotes(cities: readonly Pick<City, 'controllerId' | 'specials'>[], playerId: string): number {
  return cities
    .filter((c) => c.controllerId === playerId)
    .reduce((n, c) => n + c.specials.filter((s) => s.key === 'elysium').length, 0);
}

/** Röster utan Buy Votes: titel (skenbar, V18) + Elysium. */
export function societyVotes(state: GameState, content: Content, player: Player): number {
  if (player.status === 'burned') return 0;
  return baseSocietyVotes(content, player) + elysiumVotes(sortedValues(state.cities), player.id);
}

/** Röster som listans Buy Votes ger (även via (M)Presence). Entries i `skip` räknas inte. */
export function boughtVotes(actions: readonly SubmittedAction[], skip: ReadonlySet<number> = new Set()): number {
  let n = 0;
  actions.forEach((a, i) => {
    if (skip.has(i) || a.performer.kind !== 'vampire') return;
    const isBuy = a.actionId === 'buy_votes' || (a.actionId === 'presence_m' && a.params?.action === 'buy_votes');
    const blood = a.params?.blood;
    if (isBuy && typeof blood === 'number' && Number.isFinite(blood)) n += Math.floor(Math.max(0, blood) / BLOOD_PER_VOTE);
  });
  return n;
}

export function totalVotes(votes: VoteAllocation | undefined): number {
  return Object.values(votes ?? {}).reduce((s, n) => s + (Number.isFinite(n) ? n : 0), 0);
}

/**
 * Felmeddelande för en röstfördelning, eller null. `optionIds` = rondens
 * debattalternativ (null = ingen debatt den här ronden).
 */
export function voteProblem(votes: VoteAllocation | undefined, optionIds: readonly string[] | null, available: number): string | null {
  const entries = Object.entries(votes ?? {});
  if (entries.length === 0) return null;
  if (optionIds === null) return 'There is no debate to vote on this round';
  for (const [id, n] of entries) {
    if (!optionIds.includes(id)) return `Unknown option ${id}`;
    if (!Number.isInteger(n) || n < 0) return 'Votes must be whole numbers ≥ 0';
  }
  const used = totalVotes(votes);
  if (used > available) return `You have ${available} vote(s) but cast ${used}`;
  return null;
}

/**
 * Klampar en fördelning till `available` röster (vid upplösning, när en Buy
 * Votes strukits). Röster tas bort från alternativen i omvänd id-ordning (SOC4).
 * Okända alternativ och ogiltiga tal tas bort.
 */
export function clampVotes(votes: VoteAllocation | undefined, optionIds: readonly string[], available: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of optionIds) {
    const n = votes?.[id];
    if (typeof n === 'number' && Number.isInteger(n) && n > 0) out[id] = n;
  }
  let over = totalVotes(out) - Math.max(0, available);
  for (const id of [...optionIds].reverse()) {
    if (over <= 0) break;
    const n = out[id];
    if (n === undefined) continue;
    const cut = Math.min(n, over);
    over -= cut;
    if (n - cut > 0) out[id] = n - cut;
    else delete out[id];
  }
  return out;
}
