/**
 * GM:s schema för Vampiric Society (G9–G10): GM väljer en mall ur biblioteket
 * eller skriver en egen debatt för en rond, nu eller längre fram.
 */
import type { Content } from '../content/index.js';
import { ACTION_CATALOG } from '../catalog/registry.js';
import { CITY_STATS, FACTIONS, TITLES } from '../state/enums.js';
import { cloneJson, sortedIds } from '../state/json.js';
import type { DebateId } from '../state/ids.js';
import type { Debate, GameState, Mutable } from '../state/types.js';
import { currentDebate, ensureDebate } from './round.js';
import type { CityScope, DebateEffectSpec, DebateTemplate, VampireFilter } from './types.js';

type WorkingState = Mutable<GameState>;

export const DEBATE_TITLE_MAX = 200;
export const DEBATE_TEXT_MAX = 2000;

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

function filterProblems(who: VampireFilter | undefined, at: string): string[] {
  if (!who || typeof who !== 'object') return [`${at}: missing who`];
  const out: string[] = [];
  for (const key of ['factions', 'excludeFactions'] as const) {
    const v = who[key];
    if (v !== undefined && (!Array.isArray(v) || v.some((f) => !(FACTIONS as readonly string[]).includes(f)))) {
      out.push(`${at}: unknown sect in ${key}`);
    }
  }
  if (who.titles !== undefined && (!Array.isArray(who.titles) || who.titles.some((t) => !(TITLES as readonly string[]).includes(t)))) {
    out.push(`${at}: unknown title`);
  }
  return out;
}

function scopeProblems(scope: CityScope | undefined, at: string): string[] {
  if (scope === 'all') return [];
  if (!scope || typeof scope !== 'object' || !Array.isArray(scope.controllerFactions)) return [`${at}: invalid cities`];
  return scope.controllerFactions.some((f) => !(FACTIONS as readonly string[]).includes(f)) ? [`${at}: unknown sect`] : [];
}

function effectProblems(e: DebateEffectSpec, at: string): string[] {
  switch (e?.kind) {
    case 'action_cost': {
      const out: string[] = [];
      if (!ACTION_CATALOG[e.actionId]) out.push(`${at}: unknown action ${String(e.actionId)}`);
      if (e.amount !== 'free' && !isInt(e.amount)) out.push(`${at}: the cost change must be a whole number or free`);
      if (e.rounds !== null && !(isInt(e.rounds) && e.rounds >= 1)) out.push(`${at}: rounds must be 1 or more, or permanent`);
      out.push(...filterProblems(e.who, at));
      if (e.intoCities !== undefined) out.push(...scopeProblems(e.intoCities, at));
      return out;
    }
    case 'city_stat':
      return [
        ...((CITY_STATS as readonly string[]).includes(e.stat) ? [] : [`${at}: unknown city stat`]),
        ...(isInt(e.amount) ? [] : [`${at}: the amount must be a whole number`]),
        ...scopeProblems(e.cities, at),
      ];
    case 'blood':
    case 'vp':
      return [...(isInt(e.amount) ? [] : [`${at}: the amount must be a whole number`]), ...filterProblems(e.who, at)];
    default:
      return [`${at}: unknown effect`];
  }
}

/**
 * Kontrollerar en debatt som GM skrivit (eller valt). Regeln: 2–4 alternativ, och
 * Inner Circle har alltid ett alternativ som ger 1 VP (gd: VP and how to get them).
 * Tom lista = giltig.
 */
export function validateDebateTemplate(t: DebateTemplate): string[] {
  const out: string[] = [];
  if (typeof t.title !== 'string' || t.title.trim() === '') out.push('The debate needs a title');
  else if (t.title.length > DEBATE_TITLE_MAX) out.push('The title is too long');
  if (typeof t.text !== 'string' || t.text.length > DEBATE_TEXT_MAX) out.push('The introduction is too long');
  if (!Array.isArray(t.options) || t.options.length < 2 || t.options.length > 4) {
    out.push('A debate has 2–4 options');
    return out;
  }
  const ids = new Set<string>();
  t.options.forEach((o, i) => {
    const at = `Option ${i + 1}`;
    if (typeof o.id !== 'string' || o.id === '') out.push(`${at}: missing id`);
    else if (ids.has(o.id)) out.push(`${at}: duplicate id ${o.id}`);
    else ids.add(o.id);
    if (typeof o.name !== 'string' || o.name.trim() === '') out.push(`${at}: needs a name`);
    else if (o.name.length > DEBATE_TITLE_MAX) out.push(`${at}: the name is too long`);
    if (typeof o.text !== 'string' || o.text.length > DEBATE_TEXT_MAX) out.push(`${at}: the text is too long`);
    if (!Array.isArray(o.effects) || o.effects.length > 6) out.push(`${at}: at most 6 effects`);
    else (o.effects as readonly DebateEffectSpec[]).forEach((e, j) => out.push(...effectProblems(e, `${at}, effect ${j + 1}`)));
  });
  if (!t.options.some((o) => o.innerCircleVp)) out.push('One option must give the Inner Circle 1 VP');
  return out;
}

export type ScheduleResult = { ok: true; state: GameState } | { ok: false; errors: string[] };

/**
 * Lägger `template` i schemat för `round` (null tar bort). Gäller ronden nu om
 * den är öppen för listor: då byts rondens debatt direkt (röster som redan lämnats
 * in för gamla alternativ klampas bort vid upplösningen, SOC4). En avgjord debatt
 * kan inte bytas.
 */
export function scheduleDebate(state: GameState, round: number, template: DebateTemplate | null, content: Content): ScheduleResult {
  if (!isInt(round) || round < state.round || round > state.maxRounds) {
    return { ok: false, errors: [`Choose a round from ${state.round} to ${state.maxRounds}`] };
  }
  if (template) {
    const errors = validateDebateTemplate(template);
    if (errors.length > 0) return { ok: false, errors };
  }
  const s = cloneJson(state) as WorkingState;
  const schedule = { ...(s.debateSchedule ?? {}) } as Record<string, Mutable<DebateTemplate>>;
  if (template) schedule[String(round)] = cloneJson(template) as Mutable<DebateTemplate>;
  else delete schedule[String(round)];
  s.debateSchedule = schedule;

  if (round === state.round) {
    if (state.phase !== 'submission') return { ok: false, errors: ['The round is being resolved; schedule a later round'] };
    const current = currentDebate(s);
    if (current?.result) return { ok: false, errors: ['The debate of this round is already decided'] };
    if (current) delete s.debates[current.id as DebateId];
    ensureDebate(s, content);
  }
  return { ok: true, state: s as GameState };
}

/** Schemat i rondordning. */
export function debateSchedule(state: GameState): { round: number; template: DebateTemplate }[] {
  return Object.entries(state.debateSchedule ?? {})
    .map(([r, template]) => ({ round: Number(r), template }))
    .sort((a, b) => a.round - b.round);
}

/** Debatterna i kampanjen hittills, i rondordning (för GM). */
export function pastDebates(state: GameState): Debate[] {
  return sortedIds(state.debates)
    .map((id) => state.debates[id as DebateId]!)
    .sort((a, b) => a.round - b.round);
}
