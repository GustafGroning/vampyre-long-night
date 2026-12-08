/**
 * Sabbatens aktioner och Sabbat-baserna (2.0, "THE SABBAT" och "Sabbat actions").
 * Plan: docs/engine/sabbat-plan.md. Beslut SB1–SB10 i docs/decisions/effects.md,
 * S25 i state.md och V22 i views.md.
 *
 * Baserna ligger i `state.sabbat.bases` (S17) och syns bara för Sabbat-spelare,
 * plus för den som hittat en bas (S25). Event om baser går därför bara till
 * Sabbat-spelarna.
 */
import type { ActionContext, ActionDefinition, ActionOutcome } from '../round/actions.js';
import { burnMinion, type WorkingState } from '../round/deps.js';
import type { PhaseContext } from '../round/resolve.js';
import type { Audience, Json } from '../round/types.js';
import type { MinionLevel, MinionType } from '../state/enums.js';
import type { CityId, MinionId, PlayerId } from '../state/ids.js';
import { compareIds, sortedIds } from '../state/json.js';
import { cityStat, minionEffectiveLevel } from '../state/queries.js';
import type { GameState, Minion, Mutable, SabbatBase } from '../state/types.js';
import { addIncome, bleedCity } from './blood.js';
import { triggerFollowers } from './follow.js';
import { createMinion } from './minions.js';
import { arg, cityArg, fail, ok, strArg } from './util.js';

/** Blood per base-level som varje Sabbat-spelare får i slutet av ronden (gd: "5 blood per lvl"). */
export const SABBAT_BASE_BLOOD_PER_LEVEL = 5;

const gs = (state: WorkingState): GameState => state as GameState;

/** Sabbat-spelare (sann sekt, även dolda Archbishops) som inte är brända, i id-ordning. */
export function sabbatMemberIds(state: WorkingState | GameState): PlayerId[] {
  return sortedIds(state.players).filter((id) => {
    const p = state.players[id]!;
    return p.faction === 'sabbat' && p.status !== 'burned';
  });
}

/** Publik för event om baserna: alla Sabbat-spelare (de delar baserna, gd: "share their bases"). */
export function sabbatAudience(state: WorkingState | GameState): Audience {
  return { kind: 'players', ids: sabbatMemberIds(state) };
}

const bases = (state: WorkingState): Record<CityId, Mutable<SabbatBase>> =>
  state.sabbat.bases as Record<CityId, Mutable<SabbatBase>>;

const clampCity = (ctx: ActionContext, v: number): number => Math.max(0, Math.min(ctx.content.rules.cityStatMax, v));

/** Ändrar ett permanent stadsvärde (lägst 0, stability och masquerade högst max). */
function lowerCity(ctx: ActionContext, cityId: CityId, stat: 'stability' | 'masquerade' | 'intercept', by: number): void {
  const city = ctx.state.cities[cityId]!;
  if (stat === 'intercept') city.intercept = Math.max(0, city.intercept - by);
  else city[stat] = clampCity(ctx, city[stat] - by);
}

const cityValues = (ctx: ActionContext, cityId: CityId): { [key: string]: Json } => ({
  stability: cityStat(gs(ctx.state), ctx.content, cityId, 'stability'),
  masquerade: cityStat(gs(ctx.state), ctx.content, cityId, 'masquerade'),
  intercept: cityStat(gs(ctx.state), ctx.content, cityId, 'intercept'),
});

function addVp(ctx: ActionContext, playerId: PlayerId, amount: number, rule: string, ref?: string): void {
  if (amount === 0) return;
  const p = ctx.state.players[playerId];
  if (!p) return;
  p.vpLedger.push({ round: ctx.state.round, amount, rule, ...(ref !== undefined ? { ref } : {}) });
}

const ownerIsSabbat = (state: WorkingState, m: Minion): boolean =>
  m.owner.kind === 'player' && state.players[m.owner.id]?.faction === 'sabbat';

/**
 * Slår en D4 per minion; över minionens level bränns den (Burn the Weak!,
 * Shovelhead Attack!). Archbishopen får 1 VP per bränd minion som en spelare
 * utanför Sabbat kontrollerade (Archbishops VP, SB6).
 */
function burnRoll(ctx: ActionContext, cityId: CityId, candidates: Minion[], reason: string): { [key: string]: Json }[] {
  const rolls: { [key: string]: Json }[] = [];
  for (const m of candidates) {
    const level = minionEffectiveLevel(gs(ctx.state), ctx.content, m.id);
    const die = ctx.rng.die(4);
    const burned = die > level;
    rolls.push({ minionId: m.id, level, die, burned });
    if (!burned) continue;
    const nonSabbatPlayerMinion = m.owner.kind === 'player' && !ownerIsSabbat(ctx.state, m);
    burnMinion(ctx.state, m.id);
    if (m.owner.kind === 'player' && m.owner.id !== ctx.player.id) {
      ctx.notify('minion_burned', { minionId: m.id, reason, at: cityId }, { kind: 'players', ids: [m.owner.id] });
    }
    if (nonSabbatPlayerMinion) addVp(ctx, ctx.player.id, 1, 'archbishop:burned_minion', m.id);
  }
  return rolls;
}

const minionsIn = (state: WorkingState, cityId: CityId): Minion[] =>
  sortedIds(state.minions)
    .map((id) => state.minions[id as MinionId]!)
    .filter((m) => m.location === cityId)
    .sort((a, b) => compareIds(a.id, b.id));

// ---------------------------------------------------------------------------
// Aktionerna

/** Sabbat Sabotage: staden får −1 Masquerade eller −1 Intercept, permanent (SB1). */
export const sabbatSabotage = (ctx: ActionContext): ActionOutcome => {
  const cityId = cityArg(ctx, 'city');
  if (cityId === null) return fail('Unknown city');
  const stat = strArg(ctx, 'stat');
  if (stat !== 'masquerade' && stat !== 'intercept') return fail('Choose Masquerade or Intercept');
  lowerCity(ctx, cityId, stat, 1);
  ctx.emit('city_sabotaged', { cityId, stat, value: cityStat(gs(ctx.state), ctx.content, cityId, stat) });
  return ok();
};

/**
 * Build the Base: ny Lvl 1-bas, eller +1 level (högst 3). Staden måste ha en bas
 * eller tillhöra förklädnadens sekt; en exponerad Archbishop bygger i
 * Sabbat-städer (SB2, SB3). Kontrolleras igen vid upplösning.
 */
export const buildTheBase = (ctx: ActionContext): ActionOutcome => {
  const cityId = cityArg(ctx, 'city');
  if (cityId === null) return fail('Unknown city');
  const all = bases(ctx.state);
  const existing = all[cityId];
  const max = ctx.content.rules.sabbatBaseMaxLevel as 1 | 2 | 3;
  if (existing) {
    if (existing.level >= max) return fail(`The Sabbat base already has the highest level (${max})`);
    existing.level = (existing.level + 1) as 1 | 2 | 3;
  } else {
    const city = ctx.state.cities[cityId]!;
    const controller = city.controllerId !== null ? ctx.state.players[city.controllerId] : undefined;
    const sect = controller ? (controller.disguise ? controller.disguise.faction : controller.faction) : null;
    const wanted = ctx.player.disguise ? ctx.player.disguise.faction : 'sabbat';
    if (sect !== wanted) return fail('The city must have a Sabbat base or belong to the sect of your disguise');
    all[cityId] = { level: 1, builtRound: ctx.state.round };
  }
  const level = all[cityId]!.level;
  ctx.emit('sabbat_base_built', { cityId, level }, sabbatAudience(ctx.state));
  return ok();
};

const baseIn = (ctx: ActionContext, cityId: CityId | null, minLevel = 1): Mutable<SabbatBase> | null => {
  if (cityId === null) return null;
  const b = bases(ctx.state)[cityId];
  return b && b.level >= minLevel ? b : null;
};

/** Burn the Weak!: D4 per minion i staden med level ≤ basens; över minionens level bränns den (SB4). */
export const burnTheWeak = (ctx: ActionContext): ActionOutcome => {
  const cityId = cityArg(ctx, 'city');
  const base = baseIn(ctx, cityId);
  if (!base || cityId === null) return fail('There is no Sabbat base in the city');
  const candidates = minionsIn(ctx.state, cityId).filter(
    (m) => minionEffectiveLevel(gs(ctx.state), ctx.content, m.id) <= base.level,
  );
  const rolls = burnRoll(ctx, cityId, candidates, 'burn_the_weak');
  ctx.emit('burn_the_weak', { cityId, rolls });
  return ok();
};

/** Spreading the Truth of Cain: upp till 3 städer med bas får −1 stability, −1 MS, −1 intercept. */
export const spreadingTheTruthOfCain = (ctx: ActionContext): ActionOutcome => {
  const raw = arg(ctx, 'cities');
  const list = (Array.isArray(raw) ? raw : []).filter((v): v is string => typeof v === 'string');
  const targets = [...new Set(list)].filter((id) => id in ctx.state.cities && baseIn(ctx, id as CityId)) as CityId[];
  if (targets.length === 0) return fail('None of the cities has a Sabbat base');
  const result: { [key: string]: Json }[] = [];
  for (const cityId of targets.slice(0, 3).sort()) {
    lowerCity(ctx, cityId, 'stability', 1);
    lowerCity(ctx, cityId, 'masquerade', 1);
    lowerCity(ctx, cityId, 'intercept', 1);
    result.push({ cityId, ...cityValues(ctx, cityId) });
  }
  ctx.emit('truth_of_cain_spread', { cities: result });
  return ok();
};

/**
 * Shovelhead Attack!: Lvl 3-bas krävs. D4 per minion utanför Sabbat, −2
 * stability, −2 MS och −25 blood flow i två ronder (denna och nästa). 2 VP.
 * Basen sjunker till Lvl 1 (SB5).
 */
export const shovelheadAttack = (ctx: ActionContext): ActionOutcome => {
  const cityId = cityArg(ctx, 'city');
  const base = baseIn(ctx, cityId, 3);
  if (!base || cityId === null) return fail('There is no Lvl 3 Sabbat base in the city');
  const candidates = minionsIn(ctx.state, cityId).filter((m) => !ownerIsSabbat(ctx.state, m));
  const rolls = burnRoll(ctx, cityId, candidates, 'shovelhead_attack');
  lowerCity(ctx, cityId, 'stability', 2);
  lowerCity(ctx, cityId, 'masquerade', 2);
  ctx.state.cities[cityId]!.modifiers.push({
    stat: 'bloodFlow',
    amount: -25,
    source: `action:shovelhead_attack:${ctx.entry.id}`,
    expiresAfterRound: ctx.state.round + 1,
  });
  addVp(ctx, ctx.player.id, 2, 'shovelhead_attack', cityId);
  base.level = 1;
  ctx.emit('shovelhead_attack', { cityId, rolls, ...cityValues(ctx, cityId), vp: 2 });
  ctx.emit('sabbat_base_built', { cityId, level: 1 }, sabbatAudience(ctx.state));
  return ok();
};

/** Picky eater (Ventrue, E8) gäller också Esbat, som är en bleed. */
const bleedPenalty = (ctx: ActionContext): number =>
  ctx.content.clans[ctx.player.clan].curse.key === 'picky_eater' ? 10 : 0;

/**
 * Esbat: bleeda en stad med bas för 2X D10 (X = basens level, SB8). Med
 * `reward: vp` får spelaren ingen blood utan 1 VP per 20 blood den hade fått.
 */
export const esbat = (ctx: ActionContext): ActionOutcome => {
  const cityId = cityArg(ctx, 'city');
  const base = baseIn(ctx, cityId);
  if (!base || cityId === null) return fail('There is no Sabbat base in the city');
  const reward = strArg(ctx, 'reward') === 'vp' ? 'vp' : 'blood';
  const dice = ctx.rng.roll(2 * base.level, 10);
  const rolled = dice.reduce((s, d) => s + d, 0);
  const penalty = bleedPenalty(ctx);
  if (reward === 'blood') {
    bleedCity(ctx, cityId, rolled, { penalty, dice });
  } else {
    const r = bleedCity(ctx, cityId, rolled, { penalty: Number.MAX_SAFE_INTEGER, dice });
    const wouldGain = Math.max(0, r.drained - penalty);
    const vp = Math.floor(wouldGain / 20);
    addVp(ctx, ctx.player.id, vp, 'esbat', cityId);
    ctx.emit('esbat_vp', { cityId, wouldGain, vp });
  }
  return ok();
};

const CRUSADE_TYPES: readonly MinionType[] = ['ghoul', 'harpy', 'eye'];

/**
 * Call a Crusade!: +250 blood (fas 5c), två Lvl 2-minions av vald typ i
 * vampyrens stad, +1 action nästa rond. Archbishopen blir exponerad: förlorar
 * förklädnaden men behåller sina städer (SB7, öppen fråga i BACKLOG).
 */
export const callACrusade = (ctx: ActionContext): ActionOutcome => {
  if (!ctx.player.disguise) return fail('You are already exposed');
  const types = ['minion1', 'minion2'].map((k) => strArg(ctx, k));
  if (!types.every((t) => CRUSADE_TYPES.includes(t as MinionType))) return fail('Choose Ghoul, Harpy or Eye for both minions');
  const location = ctx.player.location;
  if (location === null) return fail('The vampire is not on the map');
  const formerDisguise = ctx.player.disguise;
  ctx.player.disguise = null;
  ctx.player.actionBudgetModifiers.push({ round: ctx.state.round + 1, kind: 'bonus', amount: 1, source: 'call_a_crusade' });
  for (const t of types) createMinion(ctx, t as MinionType, 2 as MinionLevel, location);
  // Inkomsten betalas i fas 5c som annan aktionsinkomst.
  addIncome(ctx, 250);
  ctx.emit(
    'archbishop_exposed',
    { playerId: ctx.player.id, formerTitle: formerDisguise.title, formerFaction: formerDisguise.faction, by: 'call_a_crusade' },
    { kind: 'public' },
  );
  return ok();
};

/**
 * Conquer in the Name of Cain!: exponerad Archbishop flyttar till en grannstad
 * (eller en stad med Sabbat-bas, som räknas som granne för Sabbat-aktioner) och
 * contestar den (SB9). Själva striden om staden (fas 4a) byggs i effektsteg 5.
 */
export const conquerInTheNameOfCain = (ctx: ActionContext): ActionOutcome => {
  if (ctx.player.disguise) return fail('Only an exposed Archbishop can conquer in the name of Cain');
  const to = cityArg(ctx, 'city');
  if (to === null) return fail('Unknown city');
  const from = ctx.player.location;
  if (from === null) return fail('The vampire is not on the map');
  if (from === to) return fail('The vampire is already in the city');
  const near = ctx.state.cities[from]!.adjacent.includes(to) || to in ctx.state.sabbat.bases;
  if (!near) return fail(`${to} is not adjacent to ${from} and has no Sabbat base`);
  const city = ctx.state.cities[to]!;
  if (city.controllerId === ctx.player.id) return fail('You already control the city');
  ctx.player.location = to;
  ctx.emit('moved', { performer: { kind: 'vampire' }, from, to });
  triggerFollowers(ctx, { kind: 'player', id: ctx.player.id }, to);
  if (!city.contestants.some((c) => c.playerId === ctx.player.id)) {
    city.contestants = [...city.contestants, { playerId: ctx.player.id, sinceRound: ctx.state.round }].sort((a, b) =>
      compareIds(a.playerId, b.playerId),
    );
  }
  ctx.emit('city_contested', { cityId: to }, { kind: 'public' });
  return ok();
};

// ---------------------------------------------------------------------------
// Basernas löpande effekter

/**
 * Fas 5c: varje Sabbat-spelare får 5 blood per base-level, summerat över alla
 * baser (SB10). Torpida får också; brända inte.
 */
export function paySabbatBaseIncome(ctx: PhaseContext): void {
  const all = ctx.state.sabbat.bases as Record<CityId, SabbatBase>;
  const levels = sortedIds(all).reduce((s, id) => s + all[id as CityId]!.level, 0);
  if (levels === 0) return;
  const amount = levels * SABBAT_BASE_BLOOD_PER_LEVEL;
  for (const pid of sabbatMemberIds(ctx.state)) {
    ctx.state.players[pid]!.blood += amount;
    ctx.emit('sabbat_base_income', { amount, levels }, pid);
  }
}

/** Sabbatens faction actions: aktioner med krav på sekt Sabbat eller titel Archbishop. */
export function isSabbatFactionAction(def: Pick<ActionDefinition, 'category' | 'factions' | 'titles'>): boolean {
  if (def.category !== 'faction') return false;
  return (def.factions?.includes('sabbat') ?? false) || (def.titles?.includes('archbishop') ?? false);
}

/**
 * "+X stealth on all sabbat faction action targeting the city. Where X is the
 * base Lvl" (SB2). Riktar aktionen sig mot flera städer gäller lägsta level, och
 * 0 om någon av dem saknar bas. Räknas innan handlern körs (M18).
 */
export function sabbatBaseStealthBonus(
  state: GameState,
  def: Pick<ActionDefinition, 'category' | 'factions' | 'titles'>,
  targetCities: readonly CityId[],
): number {
  if (!isSabbatFactionAction(def) || targetCities.length === 0) return 0;
  let min = Infinity;
  for (const id of targetCities) {
    const b = state.sabbat.bases[id];
    if (!b) return 0;
    min = Math.min(min, b.level);
  }
  return Number.isFinite(min) ? min : 0;
}

/** Aktioner som visar att det finns en Sabbat-bas i målstaden för den som ser dem (S25). */
export const BASE_REVEALING_ACTIONS: ReadonlySet<string> = new Set([
  'build_the_base',
  'burn_the_weak',
  'spreading_the_truth_of_cain',
  'shovelhead_attack',
  'esbat',
]);
