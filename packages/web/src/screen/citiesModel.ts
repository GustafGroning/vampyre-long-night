/**
 * Cities-fliken och stadsdialogen på kartan, ur motorns `PlayerView`.
 *
 * Stadens värden (`PlayerView.cities`) är publika (V5). Det spelaren själv vet
 * kommer från förra rondens events i vyn, som motorn redan har filtrerat:
 * - `city_income` (fas 5a): vad spelarens städer gav i blood flow.
 * - `action_observed`: aktioner spelaren såg i eller mot staden, via egen
 *   intercept, en Informant eller som controller via stadens intercept (gd:115).
 *
 * Inget räknas om här och ingen "last known" sparas (V17).
 */
import type { ActionRegistry, Content, EventView, Json, PlayerView } from '@vampyre/engine';
import type { CityEntry, CityStat, FactionKey } from './model';
import { sabbatBaseLabel } from './mapModel';

type Obj = { [key: string]: Json };
const isObj = (x: Json | undefined): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const strings = (x: Json | undefined): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : []);

function names(view: PlayerView) {
  const player = (id: string) => (id === view.me.id ? 'You' : (view.players.find((p) => p.id === id)?.name ?? 'Unknown vampire'));
  const minion = (id: string) =>
    view.me.minions.find((m) => m.id === id)?.name ?? view.minions.find((m) => m.id === id)?.name ?? 'Unknown minion';
  const city = (id: string) => view.cities.find((c) => c.id === id)?.name ?? id;
  return { player, minion, city };
}

/** "Lady Ashford: Bleed", "Jenny (Lady Ashford's minion): Move → East". */
export function describeObserved(view: PlayerView, registry: ActionRegistry, data: Obj): string {
  const n = names(view);
  const perf = isObj(data.performer) ? data.performer : {};
  let who = 'Someone';
  if (perf.kind === 'vampire' && typeof perf.playerId === 'string') who = n.player(perf.playerId);
  if (perf.kind === 'minion' && typeof perf.minionId === 'string') {
    const owner = typeof perf.controllerId === 'string' ? n.player(perf.controllerId) : null;
    const ownerLabel = owner === null ? '' : owner === 'You' ? ' (your minion)' : ` (${owner}'s minion)`;
    who = `${n.minion(perf.minionId)}${ownerLabel}`;
  }
  const actionId = typeof data.actionId === 'string' ? data.actionId : '';
  const action = registry[actionId]?.name ?? actionId;
  const t = isObj(data.targets) ? data.targets : {};
  const targets = [
    ...strings(t.cities).map(n.city),
    ...strings(t.players).map(n.player),
    ...strings(t.minions).map(n.minion),
  ];
  return `${who}: ${action}${targets.length ? ` → ${targets.join(', ')}` : ''}`;
}

/** Aktioner spelaren såg i staden (`at`) eller mot den (målstad) förra ronden. */
function observedIn(view: PlayerView, registry: ActionRegistry, cityId: string, events: readonly EventView[]): string[] {
  return events
    .filter((e) => e.kind === 'action_observed' && e.data)
    .filter((e) => e.data!.at === cityId || strings(isObj(e.data!.targets) ? e.data!.targets.cities : undefined).includes(cityId))
    .map((e) => describeObserved(view, registry, e.data!));
}

/** Vad staden gav spelaren i fas 5a förra ronden, eller null. */
function incomeLastRound(events: readonly EventView[], cityId: string): number | null {
  for (const e of events) {
    if (e.kind !== 'city_income' || !e.data || !isObj(e.data.cities)) continue;
    const v = e.data.cities[cityId];
    if (typeof v === 'number') return v;
  }
  return null;
}

export function buildCityEntries(view: PlayerView, content: Content, registry: ActionRegistry): CityEntry[] {
  const n = names(view);
  const max = content.rules.cityStatMax;
  const factionOf = new Map(view.map.cities.map((c) => [c.id, c.faction as FactionKey | null]));
  const baseOf = new Map(view.map.cities.map((c) => [c.id, c.sabbatBase ? sabbatBaseLabel(c.sabbatBase) : null]));
  const events = view.events;
  const stat = (value: number, base: number, m: number | null): CityStat => ({ value, base, max: m });

  return view.cities
    .map((c): CityEntry => {
      const yours = c.controllerId === view.me.id;
      const contested = c.contestants.length > 0;
      return {
        id: c.id,
        name: c.name,
        yours,
        controller:
          c.controllerId === null ? null : { name: n.player(c.controllerId), faction: factionOf.get(c.id) ?? null },
        contested,
        contestants: c.contestants.map((x) => n.player(x.playerId)),
        stats: {
          stability: stat(c.effective.stability, c.base.stability, max),
          masquerade: stat(c.effective.masquerade, c.base.masquerade, max),
          intercept: stat(c.effective.intercept, c.base.intercept, null),
          bloodFlow: stat(c.effective.bloodFlow, c.base.bloodFlow, null),
        },
        // Fas 5a (gd:955): controllern får stadens nuvarande blood flow, inte om den är contested (gd:507).
        income: yours ? (contested ? 0 : c.effective.bloodFlow) : null,
        incomeLastRound: incomeLastRound(events, c.id),
        influence: c.influence,
        revoltCounters: c.revoltCounters,
        problems: c.problems.map((p) => p.name),
        specials: c.specials.map((s) => s.name),
        masqueradeViolation: c.masqueradeViolation !== null,
        port: c.isPort,
        seaRegions: c.seaRegions.map((id) => view.seaRegions.find((s) => s.id === id)?.name ?? id),
        adjacent: c.adjacent.map(n.city),
        seenLastRound: observedIn(view, registry, c.id, events),
        sabbatBase: baseOf.get(c.id) ?? null,
      };
    })
    .sort((a, b) => Number(b.yours) - Number(a.yours) || a.name.localeCompare(b.name, 'en'));
}
