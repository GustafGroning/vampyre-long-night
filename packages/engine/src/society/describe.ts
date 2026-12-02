/** Läsbara (engelska) rader för debatternas effekter, som spelaren ser. */
import type { Faction, Title } from '../state/enums.js';
import type { CityScope, DebateEffectSpec, VampireFilter } from './types.js';

const FACTION_NAME: Record<Faction, string> = { camarilla: 'Camarilla', anarch: 'Anarch', sabbat: 'Sabbat' };
const TITLE_NAME: Record<Title, string> = {
  inner_circle: 'Inner Circle member',
  justicar: 'Justicar',
  prince: 'Prince',
  baron: 'Baron',
  archbishop: 'Archbishop',
};
const STAT_NAME = { stability: 'stability', masquerade: 'masquerade', intercept: 'intercept', bloodFlow: 'blood flow' } as const;

const list = (xs: readonly string[]): string =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`;

/** "every Prince", "Camarilla vampires", "non-Camarilla vampires", "every vampire". */
export function describeWho(who: VampireFilter, plural = true): string {
  const parts: string[] = [];
  if (who.factions?.length) parts.push(list(who.factions.map((f) => FACTION_NAME[f])));
  if (who.excludeFactions?.length) parts.push(`non-${list(who.excludeFactions.map((f) => FACTION_NAME[f]))}`);
  if (who.titles?.length) {
    const t = list(who.titles.map((x) => TITLE_NAME[x]));
    return parts.length ? `every ${parts.join(' ')} ${t}` : `every ${t}`;
  }
  if (parts.length === 0) return plural ? 'all vampires' : 'every vampire';
  return `${parts.join(' ')} vampires`;
}

export function describeCities(scope: CityScope): string {
  if (scope === 'all') return 'all cities';
  return `all ${list(scope.controllerFactions.map((f) => FACTION_NAME[f]))} cities`;
}

const cap = (s: string): string => `${s[0]!.toUpperCase()}${s.slice(1)}`;

const rounds = (n: number | null): string => (n === null ? 'permanently' : n === 1 ? 'for 1 round' : `for ${n} rounds`);

export function describeEffect(e: DebateEffectSpec): string {
  switch (e.kind) {
    case 'action_cost': {
      const into = e.intoCities ? ` to move into ${describeCities(e.intoCities).replace(/^all /, 'one of the ')}` : '';
      const who = describeWho(e.who);
      const when = e.rounds === null ? '(permanent)' : `${rounds(e.rounds)}, starting next round`;
      if (e.amount === 'free') return `${e.actionName} is free for ${who}${into} ${when}.`;
      const sign = e.amount >= 0 ? `${e.amount} more` : `${-e.amount} less`;
      return `${e.actionName} costs ${who} ${sign} blood${into} ${when}.`;
    }
    case 'city_stat': {
      const verb = e.amount >= 0 ? 'gain' : 'lose';
      return `${cap(describeCities(e.cities))} ${verb} ${Math.abs(e.amount)} ${STAT_NAME[e.stat]}.`;
    }
    case 'blood': {
      const who = describeWho(e.who, false);
      const one = who.startsWith('every');
      return e.amount >= 0
        ? `${cap(who)} ${one ? 'gains' : 'gain'} ${e.amount} blood.`
        : `${cap(who)} ${one ? 'pays' : 'pay'} ${-e.amount} blood.`;
    }
    case 'vp': {
      const who = describeWho(e.who, false);
      const one = who.startsWith('every');
      return e.amount >= 0
        ? `${cap(who)} ${one ? 'gains' : 'gain'} ${e.amount} VP.`
        : `${cap(who)} ${one ? 'loses' : 'lose'} ${-e.amount} VP.`;
    }
  }
}

export const INNER_CIRCLE_VP_LINE = 'Every Inner Circle member gains 1 VP.';

/** Alla rader för ett alternativ, i ordning. */
export function describeOption(o: { effects: readonly DebateEffectSpec[]; innerCircleVp: boolean }): string[] {
  return [...o.effects.map(describeEffect), ...(o.innerCircleVp ? [INNER_CIRCLE_VP_LINE] : [])];
}
