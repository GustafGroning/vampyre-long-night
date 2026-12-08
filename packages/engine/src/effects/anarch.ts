/**
 * Anarch- och Baron-aktionerna (gd:1868–1922 i "Vampire the long night 2.0")
 * och de tre Anarch-specialerna på städer. Beslut AN1–AN12 i
 * docs/decisions/anarch.md, plan i docs/engine/anarch-plan.md.
 *
 * Allt läses från arbetskopian av state vid upplösning: kraven som katalogen
 * kollade mot spelarens vy (stability ≤ 1, egen minion i domänen …) kollas igen
 * här, eftersom tidigare aktioner i ronden kan ha ändrat dem (K4).
 */
import type { ActionContext, ActionOutcome } from '../round/actions.js';
import { burnMinion } from '../round/deps.js';
import type { PhaseContext } from '../round/resolve.js';
import type { Json } from '../round/types.js';
import { STARTING_CITY_SPECIALS } from '../content/titles.js';
import type { Content } from '../content/index.js';
import type { Faction } from '../state/enums.js';
import type { CityId, MinionId, PlayerId } from '../state/ids.js';
import { takeId } from '../state/ids.js';
import { compareIds, sortedIds } from '../state/json.js';
import { apparentFaction, cityStat, citySect, controlledCityIds, domainCityIds, minionEffectiveLevel } from '../state/queries.js';
import type { GameState, Minion, Mutable } from '../state/types.js';
import { addIncome, bleedCity } from './blood.js';
import { triggerFollowers } from './follow.js';
import { createMinion, relocatePlayer } from './minions.js';
import { moveBlocked } from './movement.js';
import { takeCity } from './territory.js';
import { arg, cityArg, fail, ok, strArg } from './util.js';

const gs = (ctx: { state: unknown }): GameState => ctx.state as GameState;
const clampStat = (content: Content, v: number): number => Math.max(0, Math.min(content.rules.cityStatMax, v));

/** Egen minion med id i params[key], eller null. */
function ownMinionArg(ctx: ActionContext, key: string): Mutable<Minion> | null {
  const id = strArg(ctx, key) as MinionId | null;
  const m = id ? ctx.state.minions[id] : undefined;
  return m && m.owner.kind === 'player' && m.owner.id === ctx.player.id ? m : null;
}

/** Alla `${prefix}N`-params i ordning (choice1, choice2 …). */
function numbered(ctx: ActionContext, prefix: string): Array<{ i: number; value: string }> {
  const out: Array<{ i: number; value: string }> = [];
  for (let i = 1; ; i++) {
    const v = strArg(ctx, `${prefix}${i}`);
    if (v === null) break;
    out.push({ i, value: v });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Anarch actions (alla Anarchs)

/**
 * Anarch Highway (gd:1872): upp till 2 egna minions flyttar till en stad som är
 * granne till var och en av dem. En minion som inte längre kan flytta dit (bränd,
 * redan där, inte granne) hoppas över; aktionen misslyckas bara om ingen kunde
 * flytta (AN1). Varje förflyttning triggar Follow Them.
 */
export const anarchHighway = (ctx: ActionContext): ActionOutcome => {
  const to = cityArg(ctx, 'to');
  if (to === null) return fail('Unknown city');
  const ids = arg(ctx, 'minions');
  const list = (Array.isArray(ids) ? ids : []).filter((x): x is string => typeof x === 'string').slice(0, 2);
  const moved: Json[] = [];
  const skipped: Json[] = [];
  for (const id of list) {
    const m = ctx.state.minions[id as MinionId];
    if (!m || m.owner.kind !== 'player' || m.owner.id !== ctx.player.id) {
      skipped.push({ minionId: id, reason: 'The minion is no longer yours' });
      continue;
    }
    const blocked = moveBlocked(ctx.state, m.location, to, { kind: 'adjacent' });
    if (blocked) {
      skipped.push({ minionId: id, reason: blocked });
      continue;
    }
    const from = m.location;
    m.location = to;
    moved.push({ minionId: m.id, from, to });
    triggerFollowers(ctx, { kind: 'minion', id: m.id }, to);
  }
  if (moved.length === 0) return fail('None of the minions could move there');
  ctx.emit('minions_moved', { moved, skipped });
  return ok();
};

/** Anarch Free Press (gd:1878): staden får +2 intercept resten av ronden (AN2). */
export const anarchFreePress = (ctx: ActionContext): ActionOutcome => {
  const cityId = cityArg(ctx, 'city');
  if (cityId === null) return fail('Unknown city');
  ctx.state.cities[cityId]!.modifiers.push({
    stat: 'intercept',
    amount: 2,
    source: `action:anarch_free_press:${ctx.entry.id}`,
    expiresAfterRound: ctx.state.round,
  });
  ctx.emit('city_buffed', { cityId, stat: 'intercept', amount: 2, untilEndOfRound: ctx.state.round });
  return ok();
};

/**
 * Anarch Mission (gd:1884): minionen får +1 aktion den här ronden. Själva extra
 * aktionen godkänns redan av utkastanalysen (analyze.ts, `grantsMinionAction`)
 * och måste stå efter missionen i listan. Här kollas bara att minionen finns (AN3).
 */
export const anarchMission = (ctx: ActionContext): ActionOutcome => {
  const m = ownMinionArg(ctx, 'minionId');
  if (!m) return fail('The minion is no longer yours');
  ctx.emit('minion_action_granted', { minionId: m.id });
  return ok();
};

/** Anarch Sabotage (gd:1890): staden får −1 Stability eller −1 Intercept permanent, aldrig under 0 (AN4). */
export const anarchSabotage = (ctx: ActionContext): ActionOutcome => {
  const cityId = cityArg(ctx, 'city');
  if (cityId === null) return fail('Unknown city');
  const stat = strArg(ctx, 'stat');
  if (stat !== 'stability' && stat !== 'intercept') return fail('Choose Stability or Intercept');
  const city = ctx.state.cities[cityId]!;
  if (stat === 'stability') city.stability = clampStat(ctx.content, city.stability - 1);
  else city.intercept = Math.max(0, city.intercept - 1);
  ctx.emit('city_sabotaged', { cityId, stat, value: cityStat(gs(ctx), ctx.content, cityId, stat) });
  return ok();
};

// ---------------------------------------------------------------------------
// Baron actions

/** Väntande utdrivningar från Anarch Revolt: spelare -> staden de drivs ut ur (fas 4b). */
const OUSTED = 'revoltOusted';

/** Sekt som en minion räknas till vid Anarch Revolt: ägarens synliga sekt (AN6). */
function minionSect(state: GameState, m: Minion): Faction | null {
  if (m.owner.kind !== 'player') return null;
  const owner = state.players[m.owner.id];
  return owner ? apparentFaction(owner) : null;
}

/**
 * Anarch Revolt (gd:1900). Staden måste ha stability ≤ 1 när aktionen löses.
 * En revolt counter läggs först, sedan görs ett val per counter i ordning
 * (`choice1` …), sedan får vampyren 1 VP och staden −1 masquerade (AN5–AN8).
 */
export const anarchRevolt = (ctx: ActionContext): ActionOutcome => {
  const cityId = cityArg(ctx, 'city');
  if (cityId === null) return fail('Unknown city');
  const city = ctx.state.cities[cityId]!;
  const stability = cityStat(gs(ctx), ctx.content, cityId, 'stability');
  if (stability > 1) return fail(`The city's Stability is ${stability}, it must be 1 or lower`);

  city.revoltCounters += 1;
  const counters = city.revoltCounters;
  const choices = numbered(ctx, 'choice').slice(0, counters);
  ctx.notify('revolt_counter_placed', { cityId, revoltCounters: counters }, { kind: 'public' });

  const applied: Json[] = [];
  let tookControl = false;
  for (const { value } of choices) {
    switch (value) {
      case 'burn_minions': {
        // D4 per Camarilla- och Sabbat-minion i staden; över minionens level = bränd.
        let burned = 0;
        for (const id of sortedIds(ctx.state.minions)) {
          const m = ctx.state.minions[id];
          if (!m || m.location !== cityId) continue;
          const sect = minionSect(gs(ctx), m);
          if (sect !== 'camarilla' && sect !== 'sabbat') continue;
          const level = minionEffectiveLevel(gs(ctx), ctx.content, m.id);
          const roll = ctx.rng.die(4);
          if (roll <= level) continue;
          const owner = m.owner.kind === 'player' ? m.owner.id : null;
          burnMinion(ctx.state, m.id);
          burned += 1;
          if (owner) ctx.notify('minion_burned', { minionId: id, cityId, cause: 'anarch_revolt', roll }, { kind: 'players', ids: [owner] });
        }
        applied.push({ choice: value, burned });
        break;
      }
      case 'oust_ruler': {
        // Om controllern är i staden: −D100 blood nu, flyttas till slumpad grannstad i fas 4b.
        const rulerId = city.controllerId;
        const ruler = rulerId ? ctx.state.players[rulerId] : undefined;
        if (ruler && ruler.status !== 'burned' && ruler.location === cityId && ruler.id !== ctx.player.id) {
          const lost = Math.min(ruler.blood, ctx.rng.die(100));
          ruler.blood -= lost;
          const pending = (ctx.scratch[OUSTED] ??= {}) as Record<string, Json>;
          pending[ruler.id] = cityId;
          ctx.notify('ousted_by_revolt', { cityId, bloodLost: lost }, { kind: 'players', ids: [ruler.id] });
        }
        // Den som revolterar får inte veta om controllern var där (dold position, AN6).
        applied.push({ choice: value });
        break;
      }
      case 'bleed': {
        const flow = cityStat(gs(ctx), ctx.content, cityId, 'bloodFlow');
        bleedCity(ctx, cityId, Math.floor(flow / 2));
        city.bloodFlow = Math.max(0, city.bloodFlow - 10);
        applied.push({ choice: value });
        break;
      }
      case 'ghouls':
      case 'harpies': {
        const type = value === 'ghouls' ? 'ghoul' : 'harpy';
        const ids = [createMinion(ctx, type, 1, cityId).id, createMinion(ctx, type, 1, cityId).id];
        applied.push({ choice: value, minionIds: ids });
        break;
      }
      case 'move_and_contest': {
        const from = ctx.player.location;
        if (from !== cityId) {
          relocatePlayer(ctx, ctx.player, cityId);
          ctx.emit('moved', { performer: { kind: 'vampire' }, from, to: cityId });
        }
        // Ingen contest av egen eller okontrollerad stad (AN8).
        const contesting =
          city.controllerId !== null &&
          city.controllerId !== ctx.player.id &&
          !city.contestants.some((c) => c.playerId === ctx.player.id);
        if (contesting) {
          city.contestants = [...city.contestants, { playerId: ctx.player.id, sinceRound: ctx.state.round }].sort((a, b) =>
            compareIds(a.playerId, b.playerId),
          );
          ctx.notify('city_contested', { cityId, by: ctx.player.id }, { kind: 'public' });
        }
        applied.push({ choice: value, contested: contesting });
        break;
      }
      case 'take_control': {
        if (city.revoltCounters < ctx.content.rules.revoltCountersForTakeover || tookControl) {
          applied.push({ choice: value, skipped: 'not enough revolt counters' });
          break;
        }
        if (city.controllerId !== ctx.player.id) takeCity(ctx, cityId, ctx.player.id, 'city_taken:anarch_revolt');
        city.revoltCounters = 0;
        city.bloodFlow = Math.max(0, city.bloodFlow - 10);
        tookControl = true;
        applied.push({ choice: value });
        break;
      }
      default:
        applied.push({ choice: value, skipped: 'unknown choice' });
    }
  }

  ctx.player.vpLedger.push({ round: ctx.state.round, amount: 1, rule: 'anarch_revolt', ref: cityId });
  city.masquerade = clampStat(ctx.content, city.masquerade - 1);
  ctx.emit('revolt', { cityId, revoltCounters: city.revoltCounters, applied, vp: 1 });
  return ok();
};

/**
 * Fas 4b: controllers som drevs ut av Anarch Revolt flyttas till en slumpad
 * grannstad (gd:1903 "at the end of round"). Står de inte längre i staden
 * händer inget (AN6).
 */
export function revoltOustPhase(ctx: PhaseContext): void {
  const pending = ctx.resolution.scratch[OUSTED] as Record<string, Json> | undefined;
  if (!pending) return;
  for (const pid of (Object.keys(pending) as PlayerId[]).sort(compareIds)) {
    const from = pending[pid] as CityId;
    const p = ctx.state.players[pid];
    if (!p || p.status === 'burned' || p.location !== from) continue;
    const options = ctx.state.cities[from]!.adjacent;
    if (options.length === 0) continue;
    const to = ctx.rng('revolt_oust', pid).pick(options);
    p.location = to;
    ctx.emit('moved', { performer: { kind: 'vampire' }, from, to, cause: 'anarch_revolt' }, pid);
  }
  delete ctx.resolution.scratch[OUSTED];
}

/** Lägger en Anarch-special på staden om den inte redan har den (AN10). */
function addSpecial(ctx: ActionContext, cityId: CityId, key: string): boolean {
  const def = STARTING_CITY_SPECIALS[key];
  const city = ctx.state.cities[cityId]!;
  if (!def || city.specials.some((s) => s.key === key)) return false;
  city.specials.push({
    id: takeId(ctx.state.counters, 'feature'),
    key,
    name: def.name,
    createdRound: ctx.state.round,
    expiresAfterRound: null,
    data: { origin: 'organize_resistance', ownerId: ctx.player.id, text: def.text },
  });
  ctx.notify('city_special_added', { cityId, key, name: def.name }, { kind: 'public' });
  return true;
}

const SPECIAL_CHOICES: Record<string, string> = {
  special_stronghold: 'anarch_stronghold',
  special_political_hub: 'anarch_political_hub',
  special_free_press: 'anarch_free_press',
};

/**
 * Organize Resistance (gd:1910): bränn en egen minion i domänen och välj X
 * effekter, X = minionens level när aktionen löses (AN9, AN10).
 */
export const organizeResistance = (ctx: ActionContext): ActionOutcome => {
  const m = ownMinionArg(ctx, 'minionId');
  if (!m) return fail('The minion is no longer yours');
  const domain = domainCityIds(gs(ctx), ctx.content, ctx.player.id);
  if (!domain.includes(m.location)) return fail('The minion is not in your domain');
  const level = minionEffectiveLevel(gs(ctx), ctx.content, m.id);
  const picks = numbered(ctx, 'effect').slice(0, level);
  const minionId = m.id;
  burnMinion(ctx.state, minionId);

  const applied: Json[] = [];
  for (const { i, value } of picks) {
    const cityId = cityArg(ctx, `city${i}`);
    if (cityId === null) {
      applied.push({ effect: value, skipped: 'unknown city' });
      continue;
    }
    const city = ctx.state.cities[cityId]!;
    const isAnarch = citySect(gs(ctx), cityId) === 'anarch';
    const isMine = city.controllerId === ctx.player.id;
    switch (value) {
      case 'anarch_stability':
      case 'anarch_intercept':
      case 'anarch_masquerade': {
        if (!isAnarch) {
          applied.push({ effect: value, cityId, skipped: 'not an Anarch city' });
          break;
        }
        if (value === 'anarch_stability') city.stability = clampStat(ctx.content, city.stability + 1);
        else if (value === 'anarch_masquerade') city.masquerade = clampStat(ctx.content, city.masquerade + 1);
        else city.intercept += 1;
        applied.push({ effect: value, cityId });
        break;
      }
      case 'gain_blood': {
        if (!isMine) {
          applied.push({ effect: value, cityId, skipped: 'not your city' });
          break;
        }
        addIncome(ctx, 50);
        city.masquerade = clampStat(ctx.content, city.masquerade - 1);
        applied.push({ effect: value, cityId });
        break;
      }
      default: {
        const key = SPECIAL_CHOICES[value];
        if (!key) {
          applied.push({ effect: value, skipped: 'unknown effect' });
        } else if (!isMine) {
          applied.push({ effect: value, cityId, skipped: 'not your city' });
        } else {
          const added = addSpecial(ctx, cityId, key);
          applied.push(added ? { effect: value, cityId } : { effect: value, cityId, skipped: 'the city already has it' });
        }
      }
    }
  }
  ctx.emit('resistance_organized', { burnedMinionId: minionId, level, applied });
  return ok();
};

// ---------------------------------------------------------------------------
// Specialerna på städer (gd:1287–1288)

/** Egen stad i params.city som har specialen `key`, eller ett fel. */
function ownSpecialCity(ctx: ActionContext, key: string): CityId | ActionOutcome {
  const cityId = cityArg(ctx, 'city');
  if (cityId === null) return fail('Unknown city');
  const city = ctx.state.cities[cityId]!;
  if (city.controllerId !== ctx.player.id) return fail('You no longer control the city');
  if (!city.specials.some((s) => s.key === key)) return fail('The city does not have the special');
  return cityId;
}
const isOutcome = (x: unknown): x is ActionOutcome => typeof x === 'object' && x !== null && 'status' in x;

/** Anarch political hub (gd:1288): en gång per rond, en stad får ±1 stability (AN11). */
export const politicalHub = (ctx: ActionContext): ActionOutcome => {
  const source = ownSpecialCity(ctx, 'anarch_political_hub');
  if (isOutcome(source)) return source;
  const target = cityArg(ctx, 'target');
  if (target === null) return fail('Unknown city');
  const dir = strArg(ctx, 'direction');
  if (dir !== 'raise' && dir !== 'lower') return fail('Choose +1 or −1');
  const city = ctx.state.cities[target]!;
  city.stability = clampStat(ctx.content, city.stability + (dir === 'raise' ? 1 : -1));
  ctx.emit('city_stability_changed', { cityId: target, stability: cityStat(gs(ctx), ctx.content, target, 'stability') });
  return ok();
};

/** Anarch free press-specialen (gd:1288): en gång per rond, en LV1 Ghoul eller Eye i staden (AN11). */
export const freePressRecruit = (ctx: ActionContext): ActionOutcome => {
  const source = ownSpecialCity(ctx, 'anarch_free_press');
  if (isOutcome(source)) return source;
  const type = strArg(ctx, 'type');
  if (type !== 'ghoul' && type !== 'eye') return fail('Choose Ghoul or Eye');
  createMinion(ctx, type, 1, source);
  return ok();
};

// ---------------------------------------------------------------------------
// Baron-VP vid rondens start

/**
 * Fas 2c (gd:963): en Baron som kontrollerar mer än en stad får 1 VP per extra
 * stad. Gäller spelarens riktiga titel, så inte en dold Archbishop (AN12).
 */
export function baronCityVpPhase(ctx: PhaseContext): void {
  for (const pid of sortedIds(ctx.state.players)) {
    const p = ctx.state.players[pid]!;
    if (p.title !== 'baron' || p.status === 'burned') continue;
    const extra = controlledCityIds(gs(ctx), pid).length - 1;
    if (extra <= 0) continue;
    p.vpLedger.push({ round: ctx.state.round, amount: extra, rule: 'baron_extra_cities' });
    ctx.emit('vp_scored', { amount: extra, rule: 'baron_extra_cities' }, pid);
  }
}
