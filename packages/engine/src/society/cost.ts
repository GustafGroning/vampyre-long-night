/**
 * Debatternas kostnadsändringar på aktioner. Räknas från spelarens vy, så att
 * gränssnittets utkast och serverns fas 1a ger samma kostnad (K1).
 */
import type { Faction, Title } from '../state/enums.js';
import type { Json } from '../round/types.js';
import type { SocietyCostData, VampireFilter } from './types.js';

/** Det kostnaden behöver ur `PlayerView` (undviker importcykel mot view/). */
export interface CostView {
  round: number;
  me: { apparent: { title: Title | null; faction: Faction } };
  societyEffects: readonly { startsRound: number; expiresAfterRound: number | null; cost: SocietyCostData }[];
}

export function matchesFilter(who: VampireFilter, apparent: { title: Title | null; faction: Faction }): boolean {
  if (who.factions?.length && !who.factions.includes(apparent.faction)) return false;
  if (who.excludeFactions?.length && who.excludeFactions.includes(apparent.faction)) return false;
  if (who.titles?.length && (apparent.title === null || !who.titles.includes(apparent.title))) return false;
  return true;
}

/**
 * Kostnaden efter aktiva debatteffekter. `free` vinner över allt annat; annars
 * summeras ändringarna och kostnaden går aldrig under 0. `to` = aktionens mål-stad
 * (behövs bara för effekter med `intoCities`).
 */
export function applySocietyCost(
  actionId: string,
  base: number,
  view: CostView,
  params: { readonly [key: string]: Json } | undefined,
): number {
  let delta = 0;
  let free = false;
  for (const e of view.societyEffects ?? []) {
    const c = e.cost;
    if (c.actionId !== actionId) continue;
    if (e.startsRound > view.round || (e.expiresAfterRound !== null && e.expiresAfterRound < view.round)) continue;
    if (!matchesFilter(c.who, view.me.apparent)) continue;
    if (c.intoCities) {
      const to = params?.to;
      if (typeof to !== 'string' || !c.intoCities.includes(to)) continue;
    }
    if (c.amount === 'free') free = true;
    else delta += c.amount;
  }
  if (free) return 0;
  return Math.max(0, base + delta);
}
