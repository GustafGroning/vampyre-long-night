/**
 * Klanregler som påverkar listan innan den lämnas in: kostnad, Trifle, budget
 * och extra val. Räknas från `PlayerView`, så att gränssnittets utkast och
 * serverns fas 1a ger samma svar (K1). Rondens klanregler (blood i slutet av
 * ronden, Madness, Prophecy …) ligger i `effects/clans.ts`.
 *
 * Beslut CL1–CL14 i docs/decisions/effects.md.
 */
import { clanHasTrait } from '../content/clans.js';
import type { Content } from '../content/index.js';
import type { ActionDefinition, ActionRegistry } from '../round/actions.js';
import type { SubmittedAction } from '../round/types.js';
import type { Clan } from '../state/enums.js';
import type { CatalogContext, ParamSpec } from './types.js';

/** Det reglerna behöver om spelaren. Finns både i `PlayerView.me` och (nästan) i `Player`. */
export interface ClanSelf {
  clan: Clan;
  blood: number;
  bloodAfterPayingLastRound: number | null;
}

/** Socialites (Toreador): faction actions kostar 5 mindre, aldrig under 0 (CL7). */
export const SOCIALITES_DISCOUNT = 5;

/**
 * Faction actions där kostnaden är blood som flyttas (Give) eller som köper
 * något per 10 (Buy Votes), inte en avgift. Socialites ger ingen rabatt där (CL7).
 */
const NOT_A_FEE = new Set(['give', 'buy_votes']);

/** Kostnad efter klanens rabatter. Körs efter debatternas ändringar. */
export function applyClanCost(def: ActionDefinition, cost: number, clan: Clan, content: Content): number {
  if (def.category === 'faction' && !NOT_A_FEE.has(def.id) && clanHasTrait(content.clans, clan, 'socialites')) {
    return Math.max(0, cost - SOCIALITES_DISCOUNT);
  }
  return cost;
}

/**
 * Over ambitious (Lasombra): har vampyren mindre blood nu än direkt efter att
 * förra rondens aktioner betalats får den inte använda Trifle (CL4).
 */
export function trifleBlocked(me: ClanSelf, content: Content): boolean {
  if (!clanHasTrait(content.clans, me.clan, 'over_ambitious')) return false;
  const before = me.bloodAfterPayingLastRound ?? null;
  return before !== null && me.blood < before;
}

/** Thaumaturgy-aktioner, både (B) och (M) (Jakob 2026-12-03). */
export const isThaumaturgy = (def: ActionDefinition | undefined): boolean =>
  def?.requires?.discipline?.key === 'thaumaturgy';

/**
 * Blood mage (Tremere): är listans enda Thaumaturgy-aktion den här, kostar den
 * ingen action (CL6). Returnerar index för den entryn, eller null.
 */
export function bloodMageFreeIndex(
  clan: Clan,
  content: Content,
  actions: readonly SubmittedAction[],
  registry: ActionRegistry,
  skip: ReadonlySet<number> = new Set(),
): number | null {
  if (!clanHasTrait(content.clans, clan, 'blood_mage')) return null;
  const idx: number[] = [];
  actions.forEach((a, i) => {
    if (!skip.has(i) && a.performer.kind === 'vampire' && isThaumaturgy(registry[a.actionId])) idx.push(i);
  });
  return idx.length === 1 ? idx[0]! : null;
}

/** Hated by kindred (Salubri): högst en Give per rond (CL8). */
export function maxGivesPerRound(clan: Clan, content: Content): number | null {
  return clanHasTrait(content.clans, clan, 'hated_by_kindred') ? 1 : null;
}

// ---------------------------------------------------------------------------
// Masters of shadows (Lasombra, CL9)

export const MASTERS_OF_SHADOWS_PARAM = 'undetectable';

const OBLIVION = new Set(['oblivion', 'oblivion_m']);

/** Index för listans första Oblivion-aktion av vampyren (bara den utlöser boonen). */
function firstOblivion(actions: readonly SubmittedAction[], skip: ReadonlySet<number>): number | null {
  const i = actions.findIndex((a, j) => !skip.has(j) && a.performer.kind === 'vampire' && OBLIVION.has(a.actionId));
  return i < 0 ? null : i;
}

/** Kan entryn bli Undetectable? Egen vampyraktion, inte Can't be hidden, inte redan Undetectable. */
function canBecomeUndetectable(a: SubmittedAction, registry: ActionRegistry): boolean {
  const def = registry[a.actionId];
  return a.performer.kind === 'vampire' && def !== undefined && typeof def.stealth === 'number';
}

/**
 * Extra val för Lasombra på rondens första Oblivion-aktion: vilken annan av
 * vampyrens egna aktioner som blir Undetectable. Valet finns bara om det finns
 * något att välja.
 */
export function clanParams(def: ActionDefinition, ctx: CatalogContext): ParamSpec[] {
  if (!OBLIVION.has(def.id) || ctx.action.performer.kind !== 'vampire') return [];
  if (!clanHasTrait(ctx.content.clans, ctx.view.me.clan, 'masters_of_shadows')) return [];
  if (firstOblivion(ctx.list, new Set()) !== ctx.index) return [];
  const options = ctx.list.flatMap((a, i) =>
    i !== ctx.index && a.key && canBecomeUndetectable(a, ctx.registry)
      ? [{ value: a.key, label: `${i + 1}. ${ctx.registry[a.actionId]?.name ?? a.actionId}` }]
      : [],
  );
  if (options.length === 0) return [];
  return [
    {
      key: MASTERS_OF_SHADOWS_PARAM,
      label: 'Masters of shadows: action that becomes Undetectable',
      kind: 'entry',
      options: () => options,
    },
  ];
}

/**
 * Index för entryn som Masters of shadows gör Undetectable, eller null. Samma
 * funktion används i utkastanalysen och i fas 1a (med strukna entries i `skip`).
 */
export function mastersOfShadowsIndex(
  clan: Clan,
  content: Content,
  actions: readonly SubmittedAction[],
  registry: ActionRegistry,
  skip: ReadonlySet<number> = new Set(),
): number | null {
  if (!clanHasTrait(content.clans, clan, 'masters_of_shadows')) return null;
  const o = firstOblivion(actions, skip);
  if (o === null) return null;
  const key = actions[o]!.params?.[MASTERS_OF_SHADOWS_PARAM];
  if (typeof key !== 'string') return null;
  const i = actions.findIndex((a, j) => j !== o && !skip.has(j) && a.key === key);
  return i >= 0 && canBecomeUndetectable(actions[i]!, registry) ? i : null;
}
