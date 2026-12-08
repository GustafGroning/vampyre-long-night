/**
 * Vampiric Society i ronden: rondens debatt skapas (SOC3), röster sparas dolt i
 * fas 1a (SOC4), debatten avgörs och vinnarens effekter sker i fas 2b (SOC5).
 */
import type { Content } from '../content/index.js';
import type { CityStat } from '../state/enums.js';
import { takeId, type DebateId, type PlayerId } from '../state/ids.js';
import { cloneJson, compareIds, sortedIds } from '../state/json.js';
import { apparentFaction, apparentTitle, citySect } from '../state/queries.js';
import type { Debate, DebateOption, GameState, JsonValue, Mutable, Player } from '../state/types.js';
import { createRng, deriveSeed } from '../rng.js';
import type { Json } from '../round/types.js';
import { describeCities, describeEffect } from './describe.js';
import { matchesFilter } from './cost.js';
import { clampVotes, type VoteAllocation } from './votes.js';
import { SOCIETY_COST_EFFECT, type CityScope, type DebateEffectSpec, type DebateTemplate, type SocietyCostData } from './types.js';

type WorkingState = Mutable<GameState>;

/** Rondens vanliga debatt, om någon. */
export function currentDebate<S extends GameState | WorkingState>(state: S): S['debates'][DebateId] | null {
  for (const id of sortedIds(state.debates)) {
    const d = state.debates[id as DebateId]!;
    if (d.kind === 'regular' && d.round === state.round) return d as S['debates'][DebateId];
  }
  return null;
}

/** Effekterna i ett alternativ (lagras som `{ effects: [...] }` i `DebateOption.effect`). */
export function optionEffects(o: Pick<DebateOption, 'effect'>): DebateEffectSpec[] {
  const e = o.effect as { effects?: unknown } | null;
  return e && typeof e === 'object' && Array.isArray(e.effects) ? (e.effects as DebateEffectSpec[]) : [];
}

export function debateFromTemplate(id: DebateId, round: number, t: DebateTemplate): Debate {
  return {
    id,
    round,
    kind: 'regular',
    templateKey: t.key,
    title: t.title,
    text: t.text,
    options: t.options.map((o) => ({
      id: o.id,
      name: o.name,
      text: o.text,
      effect: cloneJson({ effects: o.effects }) as unknown as JsonValue,
      innerCircleVp: o.innerCircleVp,
    })),
    votes: {},
    result: null,
  };
}

/**
 * Skapar rondens debatt om den saknas (muterar). Mallen dras med kampanjens seed
 * och ronden, bland mallar som inte använts än; när alla använts dras bland alla.
 */
export function ensureDebate(state: WorkingState, content: Content): void {
  if (state.phase !== 'submission' || currentDebate(state)) return;
  const scheduled = state.debateSchedule?.[String(state.round)];
  if (scheduled) {
    const id = takeId(state.counters, 'debate');
    state.debates[id] = debateFromTemplate(id, state.round, scheduled as DebateTemplate) as Mutable<Debate>;
    return;
  }
  const library = content.debates ?? [];
  if (library.length === 0) return;
  const used = new Set(Object.values(state.debates).map((d) => d.templateKey));
  const fresh = library.filter((t) => !used.has(t.key));
  const pool = fresh.length > 0 ? fresh : library;
  const template = createRng(deriveSeed(state.seed, 'debate', state.round)).pick(pool);
  const id = takeId(state.counters, 'debate');
  state.debates[id] = debateFromTemplate(id, state.round, template) as Mutable<Debate>;
}

/** Ren variant av ensureDebate. */
export function withDebate(state: GameState, content: Content): GameState {
  const s = cloneJson(state) as WorkingState;
  ensureDebate(s, content);
  return s as GameState;
}

/** Fas 1a: sparar spelarens röster (dolt), klampade till det spelaren har. */
export function recordVotes(state: WorkingState, playerId: PlayerId, votes: VoteAllocation | undefined, available: number): void {
  const d = currentDebate(state);
  if (!d || d.result) return;
  const clamped = clampVotes(
    votes,
    d.options.map((o) => o.id),
    available,
  );
  if (Object.keys(clamped).length > 0) d.votes[playerId] = clamped;
  else delete d.votes[playerId];
}

// ---------------------------------------------------------------------------
// Fas 2b

export interface SocietyPhaseContext {
  state: WorkingState;
  content: Content;
  emit(kind: string, data?: { [key: string]: Json }, playerId?: PlayerId, audience?: { kind: 'public' }): void;
  rng(...parts: Array<string | number>): { pick<T>(items: readonly T[]): T };
}

const PUBLIC = { kind: 'public' } as const;

function citiesIn(state: WorkingState, scope: CityScope): string[] {
  return sortedIds(state.cities).filter((id) => {
    if (scope === 'all') return true;
    const sect = citySect(state as GameState, id);
    return sect !== null && scope.controllerFactions.includes(sect);
  });
}

const apparent = (p: Player) => ({ title: apparentTitle(p), faction: apparentFaction(p) });

function playersMatching(state: WorkingState, who: Parameters<typeof matchesFilter>[0]): Mutable<Player>[] {
  return sortedIds(state.players)
    .map((id) => state.players[id]!)
    .filter((p) => p.status !== 'burned' && matchesFilter(who, apparent(p as Player)));
}

function clampStat(stat: CityStat, value: number, max: number): number {
  const v = Math.max(0, value);
  return stat === 'stability' || stat === 'masquerade' ? Math.min(max, v) : v;
}

function applyEffect(ctx: SocietyPhaseContext, d: Mutable<Debate>, optionName: string, e: DebateEffectSpec): void {
  const { state } = ctx;
  switch (e.kind) {
    case 'action_cost': {
      const into = e.intoCities ? citiesIn(state, e.intoCities) : null;
      const names = into?.map((id) => state.cities[id as keyof typeof state.cities]!.name) ?? [];
      const text =
        into === null
          ? describeEffect(e)
          : `${describeEffect(e)} Cities: ${names.length > 0 ? names.join(', ') : 'none'}.`;
      const data: SocietyCostData = {
        debateId: d.id,
        debateTitle: d.title,
        optionName,
        actionId: e.actionId,
        amount: e.amount,
        who: e.who,
        intoCities: into,
        text,
      };
      const id = takeId(state.counters, 'effect');
      state.effects[id] = {
        id,
        key: SOCIETY_COST_EFFECT,
        source: `debate:${d.id}`,
        ownerId: null,
        startsRound: state.round + 1,
        expiresAfterRound: e.rounds === null ? null : state.round + e.rounds,
        data: cloneJson(data) as unknown as Mutable<GameState['effects'][keyof GameState['effects']]['data']>,
      };
      return;
    }
    case 'city_stat': {
      const max = ctx.content.rules.cityStatMax;
      const ids = citiesIn(state, e.cities);
      for (const id of ids) {
        const c = state.cities[id as keyof typeof state.cities]!;
        c[e.stat] = clampStat(e.stat, c[e.stat] + e.amount, max);
      }
      ctx.emit('society_city_stat', { stat: e.stat, amount: e.amount, cities: ids, scope: describeCities(e.cities) }, undefined, PUBLIC);
      return;
    }
    case 'blood': {
      for (const p of playersMatching(state, e.who)) {
        const amount = e.amount >= 0 ? e.amount : -Math.min(p.blood, -e.amount);
        p.blood += amount;
        ctx.emit('society_blood', { debateId: d.id, amount }, p.id);
      }
      return;
    }
    case 'vp': {
      for (const p of playersMatching(state, e.who)) {
        p.vpLedger.push({ round: state.round, amount: e.amount, rule: 'debate', ref: d.id });
        ctx.emit('society_vp', { debateId: d.id, amount: e.amount }, p.id);
      }
      return;
    }
  }
}

/**
 * Fas 2b: avgör rondens debatt. Flest röster vinner; lika avgörs med seedad
 * lottning bland de lika (SOC8). Totalsiffror och vinnare är publika, vem som
 * röstade på vad stannar i `Debate.votes` (gd: "not who voted for what").
 */
export function resolveDebatePhase(ctx: SocietyPhaseContext): void {
  const d = currentDebate(ctx.state);
  if (!d || d.result || d.options.length === 0) return;
  const totals: Record<string, number> = Object.fromEntries(d.options.map((o) => [o.id, 0]));
  for (const pid of sortedIds(d.votes)) {
    for (const [oid, n] of Object.entries(d.votes[pid]!)) if (oid in totals) totals[oid] = totals[oid]! + n;
  }
  const max = Math.max(...Object.values(totals));
  const tied = d.options.map((o) => o.id).filter((id) => totals[id] === max);
  const winningOptionId = tied.length === 1 ? tied[0]! : ctx.rng('debate', d.id).pick(tied);
  d.result = { totals, winningOptionId };
  const winner = d.options.find((o) => o.id === winningOptionId)!;
  ctx.emit(
    'debate_resolved',
    { debateId: d.id, title: d.title, totals: { ...totals }, winningOptionId, winningOptionName: winner.name, tie: tied.length > 1 },
    undefined,
    PUBLIC,
  );
  for (const e of optionEffects(winner)) applyEffect(ctx, d, winner.name, e);
  if (winner.innerCircleVp) {
    for (const pid of sortedIds(ctx.state.players).sort(compareIds)) {
      const p = ctx.state.players[pid]!;
      if (p.status === 'burned' || p.title !== 'inner_circle') continue;
      p.vpLedger.push({ round: ctx.state.round, amount: 1, rule: 'debate:inner_circle', ref: d.id });
      ctx.emit('society_vp', { debateId: d.id, amount: 1 }, p.id);
    }
  }
}

/** Fas 5d: tar bort debattens kostnadseffekter som gått ut (efter att ronden räknats upp). */
export function expireSocietyEffects(state: WorkingState): void {
  for (const id of sortedIds(state.effects)) {
    const e = state.effects[id]!;
    if (e.key === SOCIETY_COST_EFFECT && e.expiresAfterRound !== null && e.expiresAfterRound < state.round) delete state.effects[id];
  }
}
