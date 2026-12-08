/**
 * Att ta en stad (gd:519 "Taking a city"): controllern byts och den nya
 * controllern får VP en gång per stad. Används av Anarch Revolt (5 revolt
 * counters); Conquer New Territory, Fight for Control m.fl. ska använda samma
 * hjälpare när de byggs (steg 5 i docs/engine/effects-plan.md).
 *
 * VP per titel (gd:519): Baron 6, Prince 8, Archbishop 3 till varje Sabbat-
 * medlem. VP räknas på spelarens riktiga titel, så en dold Archbishop som tar
 * en stad som Baron ger 3 VP till Sabbat ("they don't score VP in the same
 * way", gd:635). Beslut AN7 i docs/decisions/anarch.md.
 */
import type { ActionContext } from '../round/actions.js';
import type { Title } from '../state/enums.js';
import type { CityId, PlayerId } from '../state/ids.js';
import { compareIds, sortedIds } from '../state/json.js';

const VP_FOR_TAKING: Partial<Record<Title, number>> = { baron: 6, prince: 8 };
const ARCHBISHOP_SECT_VP = 3;

export interface TakeCityResult {
  previousController: PlayerId | null;
  /** VP som delades ut, per spelare. */
  vp: Record<string, number>;
}

/**
 * `playerId` tar kontroll över staden. Influence nollställs (gd:911). Spelaren
 * får VP om hen inte redan fått VP för just den här staden (`scoredCities`).
 */
export function takeCity(ctx: ActionContext, cityId: CityId, playerId: PlayerId, rule: string): TakeCityResult {
  const city = ctx.state.cities[cityId]!;
  const player = ctx.state.players[playerId]!;
  const previousController = city.controllerId;
  city.controllerId = playerId;
  city.influence = 0;
  // En spelare kan inte contesta sin egen stad.
  city.contestants = city.contestants.filter((c) => c.playerId !== playerId);

  const vp: Record<string, number> = {};
  if (!player.scoredCities.includes(cityId)) {
    player.scoredCities = [...player.scoredCities, cityId].sort(compareIds);
    if (player.title === 'archbishop') {
      for (const id of sortedIds(ctx.state.players)) {
        const p = ctx.state.players[id]!;
        if (p.faction !== 'sabbat' || p.status === 'burned') continue;
        p.vpLedger.push({ round: ctx.state.round, amount: ARCHBISHOP_SECT_VP, rule: `${rule}:sabbat`, ref: cityId });
        vp[id] = ARCHBISHOP_SECT_VP;
      }
    } else {
      const amount = player.title ? (VP_FOR_TAKING[player.title] ?? 0) : 0;
      if (amount > 0) {
        player.vpLedger.push({ round: ctx.state.round, amount, rule, ref: cityId });
        vp[playerId] = amount;
      }
    }
  }

  ctx.notify('city_taken', { cityId, controllerId: playerId }, { kind: 'public' });
  for (const id of Object.keys(vp)) {
    ctx.notify('vp_scored', { amount: vp[id]!, rule, cityId }, { kind: 'players', ids: [id as PlayerId] });
  }
  if (previousController !== null && previousController !== playerId) {
    ctx.notify('city_lost', { cityId, to: playerId }, { kind: 'players', ids: [previousController] });
  }
  return { previousController, vp };
}
