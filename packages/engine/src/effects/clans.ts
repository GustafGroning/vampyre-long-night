/**
 * Klanernas boons och curses som verkar under upplösningen (Long Night 2.0,
 * "THE CLANS"; designerns svar 2026-12-03 på Trello-kortet "Clan Boons & Curses").
 * Reglerna som påverkar listan före inlämning (kostnad, Trifle, budget, val) står
 * i `catalog/clans.ts`. Beslut CL1–CL14 i docs/decisions/effects.md.
 *
 * Fas 4b ("player end of round effects"), i den här ordningen per spelare:
 * Madness of prophecy (flytt), sedan blood-förluster (Decadence, A need for speed,
 * Bound by earth, Obsession), sist Prophecy of madness (information).
 * Fas 5c: Ventrue wealth (+10).
 *
 * Väntar på strid (effektsteg 3): Assassins, Brujah debate, Frenzy, More beast
 * than man. Flesh artist är kopplad via `killMinion` men ingen aktion som
 * bränner en annans minion finns ännu.
 */
import { clanHasTrait, seductionApplies } from '../content/clans.js';
import type { Content } from '../content/index.js';
import type { ActionContext, ActionDefinition, ActionOutcome } from '../round/actions.js';
import { burnMinion, type WorkingState } from '../round/deps.js';
import type { PhaseContext } from '../round/resolve.js';
import type { EntryRecord, Json } from '../round/types.js';
import type { Clan } from '../state/enums.js';
import { takeId, type CityId, type MinionId, type PlayerId } from '../state/ids.js';
import { compareIds, sortedIds, sortedValues } from '../state/json.js';
import { knownArtifactHolder, learnArtifactHolder } from '../state/knowledge.js';
import { isInDomain, playerVp } from '../state/queries.js';
import type { GameState, Minion, Mutable, Player } from '../state/types.js';

const has = (content: Content, clan: Clan, key: string): boolean => clanHasTrait(content.clans, clan, key);

// ---------------------------------------------------------------------------
// Siffror

export const VENTRUE_WEALTH = 10;
export const DECADENCE_LOSS = 5;
export const NEED_FOR_SPEED_LOSS = 5;
export const BOUND_BY_EARTH_LOSS = 10;
export const OBSESSION_LOSS = 10;
export const MADNESS_CHANCE = 0.25;
/** Flesh artist: blood per level på den brända minionen (10/20/30). */
export const FLESH_ARTIST_PER_LEVEL = 10;

/** Egna förflyttningsaktioner som räknas för A need for speed (CL10). */
const OWN_MOVES = new Set(['move', 'sail']);
/** Aktioner som ger Always listening (Nosferatu, CL12). */
const ALWAYS_LISTENING_ACTIONS = new Set(['obfuscate', 'obfuscate_m', 'hide', 'in_the_shadows']);

// ---------------------------------------------------------------------------
// Hjälpare

/** Drar blood, aldrig under 0. Returnerar hur mycket som faktiskt drogs. */
function loseBlood(player: Mutable<Player>, amount: number): number {
  const lost = Math.min(amount, Math.max(0, player.blood));
  player.blood -= lost;
  return lost;
}

const entriesOf = (ctx: PhaseContext, pid: PlayerId): EntryRecord[] =>
  Object.values(ctx.resolution.entries).filter((e) => e.playerId === pid);

/** Äger spelaren artefakten, själv eller via en egen minion (Obsession: "own"). */
function ownsArtifact(state: WorkingState, pid: PlayerId, artifactId: string): boolean {
  const a = state.artifacts[artifactId as keyof typeof state.artifacts];
  if (!a) return false;
  if (a.holder.kind === 'player') return a.holder.id === pid;
  if (a.holder.kind === 'minion') {
    const m = state.minions[a.holder.id];
    return m !== undefined && m.owner.kind === 'player' && m.owner.id === pid;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Fas 4b

/** Klanreglerna i slutet av ronden (fas 4b). */
export function clanEndOfRoundPhase(ctx: PhaseContext): void {
  const { state, content } = ctx;
  for (const pid of sortedIds(state.players)) {
    const p = state.players[pid]!;
    if (p.status === 'burned') continue;
    madnessOfProphecy(ctx, p);
    const loss = (trait: string, amount: number) => {
      const lost = loseBlood(p, amount);
      ctx.emit('clan_blood_lost', { trait, amount: lost }, pid);
    };
    if (has(content, p.clan, 'decadence')) loss('decadence', DECADENCE_LOSS);
    if (has(content, p.clan, 'a_need_for_speed') && p.status === 'active') {
      const moved = entriesOf(ctx, pid).some(
        (e) => e.status === 'resolved' && e.action.performer.kind === 'vampire' && OWN_MOVES.has(e.action.actionId),
      );
      if (!moved) loss('a_need_for_speed', NEED_FOR_SPEED_LOSS);
    }
    if (has(content, p.clan, 'bound_by_earth') && !isInDomain(state as GameState, content, pid)) {
      loss('bound_by_earth', BOUND_BY_EARTH_LOSS);
    }
    if (has(content, p.clan, 'obsession') && p.obsession && !ownsArtifact(state, pid, p.obsession.id)) {
      loss('obsession', OBSESSION_LOSS);
    }
  }
  // Information sist, så att den speglar rondens slutläge.
  for (const pid of sortedIds(state.players)) {
    const p = state.players[pid]!;
    if (p.status !== 'burned' && has(content, p.clan, 'prophecy_of_madness')) prophecyOfMadness(ctx, p);
  }
}

/** Madness of prophecy (Malkavian): 25 % att flytta till en slumpad grannstad (CL11). */
function madnessOfProphecy(ctx: PhaseContext, p: Mutable<Player>): void {
  if (!has(ctx.content, p.clan, 'madness_of_prophecy') || p.status !== 'active' || p.location === null) return;
  const rng = ctx.rng('madness', p.id);
  if (!rng.chance(MADNESS_CHANCE)) return;
  const from = p.location;
  const neighbours = [...(ctx.state.cities[from]?.adjacent ?? [])].sort(compareIds);
  if (neighbours.length === 0) return;
  const to = rng.pick(neighbours);
  p.location = to;
  ctx.emit('madness_moved', { from, to }, p.id);
}

// ---------------------------------------------------------------------------
// Prophecy of madness (Malkavian, CL13)

type Fact = { [key: string]: Json };

/**
 * En slumpad uppgift ur designerns lista: artefakter andra spelare har, spelares
 * positioner, minions positioner, Sabbat-baser, andra spelares blood och VP och
 * aktioner spelare gjort denna rond. Först dras kategori (bland dem som har
 * något att säga), sedan uppgift. Artefakter spelaren redan vet om räknas inte.
 */
export function prophecyFacts(ctx: PhaseContext, viewer: PlayerId): Fact[][] {
  const state = ctx.state as GameState;
  const others = sortedValues(state.players).filter((o) => o.id !== viewer && o.status !== 'burned');
  const artifacts = sortedValues(state.artifacts)
    .filter((a) => a.holder.kind === 'player' && a.holder.id !== viewer)
    .filter((a) => knownArtifactHolder(state, viewer, a.id) === null)
    .map((a) => ({ kind: 'artifact_holder', artifactId: a.id, definition: a.definition, playerId: (a.holder as { id: string }).id }));
  const positions = others
    .filter((o) => o.location !== null)
    .map((o) => ({ kind: 'player_location', playerId: o.id, cityId: o.location as CityId }));
  const minions = sortedValues(state.minions)
    .filter((m) => !(m.owner.kind === 'player' && m.owner.id === viewer))
    .map((m) => ({
      kind: 'minion_location',
      minionId: m.id,
      ownerKind: m.owner.kind,
      ownerId: m.owner.id,
      type: m.type,
      level: m.level,
      cityId: m.location,
    }));
  const bases = (Object.keys(state.sabbat.bases) as CityId[])
    .sort(compareIds)
    .map((cityId) => ({ kind: 'sabbat_base', cityId, level: state.sabbat.bases[cityId]!.level }));
  const blood = others.map((o) => ({ kind: 'player_blood', playerId: o.id, blood: o.blood }));
  const vp = others.map((o) => ({ kind: 'player_vp', playerId: o.id, vp: playerVp(o) }));
  const actions = Object.keys(ctx.resolution.entries)
    .sort(compareIds)
    .map((id) => ctx.resolution.entries[id]!)
    .filter((e) => e.playerId !== viewer && e.status === 'resolved')
    .map((e) => {
      const f: Fact = { kind: 'action_taken', playerId: e.playerId, actionId: e.action.actionId };
      if (e.action.performer.kind === 'minion') f.minionId = e.action.performer.minionId;
      return f;
    });
  return [artifacts, positions, minions, bases, blood, vp, actions].filter((c) => c.length > 0);
}

function prophecyOfMadness(ctx: PhaseContext, p: Player): void {
  const categories = prophecyFacts(ctx, p.id);
  if (categories.length === 0) return;
  const rng = ctx.rng('prophecy', p.id);
  const fact = rng.pick(rng.pick(categories));
  if (fact.kind === 'artifact_holder') {
    learnArtifactHolder(ctx.state, p.id, fact.artifactId as never, 'prophecy_of_madness');
  }
  ctx.emit('prophecy', { fact }, p.id);
}

// ---------------------------------------------------------------------------
// Fas 5c

/** Ventrue wealth: +10 blood varje rond (fas 5c, CL2). Inte för brända. */
export function clanIncomePhase(ctx: PhaseContext): void {
  for (const pid of sortedIds(ctx.state.players)) {
    const p = ctx.state.players[pid]!;
    if (p.status === 'burned' || !has(ctx.content, p.clan, 'ventrue_wealth')) continue;
    p.blood += VENTRUE_WEALTH;
    ctx.emit('clan_income', { trait: 'ventrue_wealth', amount: VENTRUE_WEALTH }, pid);
  }
}

// ---------------------------------------------------------------------------
// Minions som dödas (Necromancers, Flesh artist)

export type ClanEmit = (kind: string, data: { [key: string]: Json }, playerId: PlayerId) => void;

/**
 * En minion dödas av strid eller en annan effekt. Bränner den och kör klanreglerna:
 * - Necromancers (Hecata): ägaren får en Lvl 1 Ghoul i sin stad (CL14). Inte vid
 *   obetald upkeep, eftersom det inte är att bli dödad.
 * - Flesh artist (Tzimisce): `killer` får 10/20/30 blood om minionen var en annans.
 */
export function killMinion(
  state: WorkingState,
  content: Content,
  minionId: MinionId,
  emit: ClanEmit,
  opts: { killer?: PlayerId } = {},
): void {
  const m = state.minions[minionId];
  if (!m) return;
  const victim: Minion = { ...m };
  burnMinion(state, minionId);
  const ownerId = victim.owner.kind === 'player' ? victim.owner.id : null;

  const killer = opts.killer !== undefined ? state.players[opts.killer] : undefined;
  if (killer && killer.status !== 'burned' && killer.id !== ownerId && ownerId !== null && has(content, killer.clan, 'flesh_artist')) {
    const amount = FLESH_ARTIST_PER_LEVEL * victim.level;
    killer.blood += amount;
    emit('clan_blood_gained', { trait: 'flesh_artist', amount, minionId }, killer.id);
  }

  const owner = ownerId !== null ? state.players[ownerId] : undefined;
  if (!owner || owner.status === 'burned' || owner.location === null || !has(content, owner.clan, 'necromancers')) return;
  const id = takeId(state.counters, 'minion');
  const ghoul: Minion = {
    id,
    name: `${content.minionTypes.ghoul.name} ${id.slice('minion-'.length)}`,
    owner: { kind: 'player', id: owner.id },
    type: 'ghoul',
    level: 1,
    location: owner.location,
    modifiers: [],
    loyaltyCounters: content.minionTypes.ghoul.startingLoyalty,
    acquiredRound: state.round,
    origin: { kind: 'standard' },
  };
  state.minions[id] = ghoul as Mutable<Minion>;
  emit('necromancers_ghoul', { minionId: id, lost: minionId, at: owner.location }, owner.id);
}

// ---------------------------------------------------------------------------
// Stealth, intercept och hunt rolls

/** Master thieves (Ravnos): +1 stealth på Steal an artifact (CL12). */
export function clanStealthBonus(content: Content, player: Player, actionId: string, performerKind: 'vampire' | 'minion'): number {
  if (performerKind !== 'vampire') return 0;
  return has(content, player.clan, 'master_thieves') && actionId === 'steal_an_artifact' ? 1 : 0;
}

/**
 * Hunt roll-modifier för jägaren (CL12):
 * - Apex predators (Gangrel): +1 när vampyren själv jagar.
 * - Seduction (Ministry): Eye och Archon får −1 intercept när de jagar Ministry-vampyren.
 */
export function clanHuntModifier(
  state: GameState,
  content: Content,
  hunter: { kind: 'player' | 'minion'; id: string },
  target: { kind: 'player' | 'minion'; id: string },
): number {
  let mod = 0;
  if (hunter.kind === 'player') {
    const h = state.players[hunter.id as PlayerId];
    if (h && has(content, h.clan, 'apex_predators')) mod += 1;
  } else if (target.kind === 'player') {
    const m = state.minions[hunter.id as MinionId];
    const t = state.players[target.id as PlayerId];
    if (m && t && seductionApplies(content.clans, t.clan, m.type)) mod -= 1;
  }
  return mod;
}


/**
 * Always listening (Nosferatu): efter Obfuscate, (M)Obfuscate, Hide eller In the
 * shadows får vampyren +1 intercept ronden ut. Staplas inte inom samma rond (CL12).
 */
export function withAlwaysListening(def: ActionDefinition): ActionDefinition {
  if (!ALWAYS_LISTENING_ACTIONS.has(def.id)) return def;
  const inner = def.resolve;
  return {
    ...def,
    resolve: (ctx: ActionContext): ActionOutcome => {
      const out = inner(ctx);
      if (out.status !== 'resolved' || ctx.entry.action.performer.kind !== 'vampire') return out;
      if (!has(ctx.content, ctx.player.clan, 'always_listening')) return out;
      const source = 'clan:always_listening';
      const round = ctx.state.round;
      if (ctx.player.modifiers.some((m) => m.source === source && m.expiresAfterRound === round)) return out;
      ctx.player.modifiers.push({ stat: 'intercept', amount: 1, source, expiresAfterRound: round });
      ctx.emit('stat_buffed', { stat: 'intercept', amount: 1, untilEndOfRound: round, trait: 'always_listening' });
      return out;
    },
  };
}
