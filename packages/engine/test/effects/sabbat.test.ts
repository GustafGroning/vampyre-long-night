import { describe, expect, it } from 'vitest';
import { ACTION_CATALOG, stubbedActionIds } from '../../src/catalog/registry.js';
import { resolveRound } from '../../src/round/resolve.js';
import type { RoundEvent, RoundResult, SubmittedAction } from '../../src/round/types.js';
import type { CityId, PlayerId } from '../../src/state/ids.js';
import { cloneJson } from '../../src/state/json.js';
import { cityStat, playerVp } from '../../src/state/queries.js';
import type { GameState, Mutable } from '../../src/state/types.js';
import { assertValidState } from '../../src/state/validate.js';
import { buildPlayerView } from '../../src/view/player.js';
import { content, e, sub, subs, v, world, type World } from '../round/fixtures.js';

const opts = { content, registry: ACTION_CATALOG };

function run(w: World, lists: Record<string, SubmittedAction[]>, state: GameState = w.state, seed = 'r1') {
  const s = subs(...Object.entries(lists).map(([k, actions]) => sub(w.P[k]!, actions)));
  const r = resolveRound(state, s, seed, opts);
  if (r.status !== 'completed') throw new Error('väntade completed');
  assertValidState(r.state, content);
  return r as RoundResult & { status: 'completed' };
}

const events = (r: RoundResult, kind: string): RoundEvent[] => r.resolution.events.filter((ev) => ev.kind === kind);
const status = (r: RoundResult, pid: PlayerId, i: number) => r.resolution.entries[e(pid, i)]!.status;
const edit = (s: GameState, f: (m: Mutable<GameState>) => void): GameState => {
  const c = cloneJson(s) as Mutable<GameState>;
  f(c);
  return c as GameState;
};
const withBase = (s: GameState, city: string, level: 1 | 2 | 3, builtRound = 0): GameState =>
  edit(s, (c) => {
    c.sabbat.bases[city as CityId] = { level, builtRound };
  });
const C = (id: string) => id as CityId;

/** Dold Archbishop (förklädd Prince) i North, Prince i East, Baron i West. */
function table(): World {
  return world(
    {
      bishop: { title: 'archbishop', disguise: { title: 'prince', faction: 'camarilla' }, controls: ['north'], blood: 200 },
      pr: { title: 'prince', controls: ['east'], location: 'east' },
      baron: { title: 'baron', controls: ['west'], location: 'west' },
    },
    {
      gh1: { owner: 'pr', type: 'ghoul', level: 1, location: 'east' },
      gh2: { owner: 'pr', type: 'ghoul', level: 2, location: 'east' },
      gh3: { owner: 'pr', type: 'ghoul', level: 3, location: 'east' },
    },
  );
}

describe('Sabbat: aktionerna har effekter', () => {
  it('inga Sabbat- eller Archbishop-aktioner är stubbar längre (utom Justicars)', () => {
    const stubs = stubbedActionIds();
    for (const id of [
      'sabbat_sabotage',
      'build_the_base',
      'burn_the_weak',
      'spreading_the_truth_of_cain',
      'shovelhead_attack',
      'esbat',
      'call_a_crusade',
      'conquer_in_the_name_of_cain',
    ]) {
      expect(stubs).not.toContain(id);
    }
  });
});

describe('Build the Base och basernas effekter', () => {
  it('skapar en Lvl 1-bas i en stad av förklädnadens sekt; bara Sabbat får eventet', () => {
    const w = table();
    const r = run(w, { bishop: [v('build_the_base', { city: 'east' })] });
    expect(r.state.sabbat.bases[C('east')]).toEqual({ level: 1, builtRound: 1 });
    const ev = events(r, 'sabbat_base_built');
    expect(ev).toHaveLength(1);
    expect(ev[0]!.audience).toEqual({ kind: 'players', ids: [w.P.bishop] });
  });

  it('höjer en befintlig bas, högst Lvl 3', () => {
    const w = table();
    const r = run(w, { bishop: [v('build_the_base', { city: 'east' })] }, withBase(w.state, 'east', 2));
    expect(r.state.sabbat.bases[C('east')]!.level).toBe(3);
    const full = run(w, { bishop: [v('build_the_base', { city: 'east' })] }, withBase(w.state, 'east', 3));
    expect(status(full, w.P.bishop!, 0)).not.toBe('resolved');
  });

  it('en Anarch-stad duger inte för en Archbishop förklädd till Prince', () => {
    const w = table();
    const r = run(w, { bishop: [v('build_the_base', { city: 'west' })] });
    expect(status(r, w.P.bishop!, 0)).toBe('rejected');
    expect(r.state.sabbat.bases[C('west')]).toBeUndefined();
  });

  it('varje Sabbat-spelare får 5 blood per base-level i fas 5c', () => {
    const w = table();
    const s = withBase(withBase(w.state, 'east', 2), 'south', 1);
    const r = run(w, {}, s);
    const ev = events(r, 'sabbat_base_income');
    expect(ev.map((x) => [x.playerId, x.data!.amount])).toEqual([[w.P.bishop, 15]]);
    // 200 + North 100 (stadsinkomst) + 15.
    expect(r.state.players[w.P.bishop!]!.blood).toBe(315);
  });

  it('ger +level stealth på Sabbat-aktioner mot staden (Princen i East ser inte längre)', () => {
    const w = table();
    const seen = (level: 1 | 2 | 3 | null) => {
      const s = level === null ? w.state : withBase(w.state, 'east', level);
      const r = run(w, { bishop: [v('sabbat_sabotage', { city: 'east', stat: 'intercept' })] }, s);
      return events(r, 'action_observed').some((ev) => ev.audience.kind === 'players' && ev.audience.ids.includes(w.P.pr!));
    };
    // East har intercept 2, Sabbat Sabotage +2 stealth: utan bas ser controllern den.
    expect(seen(null)).toBe(true);
    expect(seen(1)).toBe(false);
  });
});

describe('Hittade baser (S25, V22)', () => {
  const sharpEyed = (s: GameState, pid: PlayerId) =>
    edit(s, (c) => {
      c.players[pid]!.modifiers.push({ stat: 'intercept', amount: 9, source: 'test', expiresAfterRound: null });
    });

  it('den som ser Build the Base hittar basen och ser den på kartan; andra ser den inte', () => {
    const w = table();
    const s = sharpEyed(w.state, w.P.pr!);
    const r = run(w, { bishop: [v('move', { to: 'east' }), v('build_the_base', { city: 'east' })] }, s);
    expect(r.state.knowledge.sabbatBases?.[w.P.pr!]?.[C('east')]).toMatchObject({ level: 1, builtRound: 1, round: 1 });
    const mapCity = (pid: PlayerId) => buildPlayerView(r.state, content, pid).map.cities.find((c) => c.id === 'east')!;
    expect(mapCity(w.P.pr!).sabbatBase).toEqual({ level: 1, seenRound: 1 });
    expect(mapCity(w.P.baron!).sabbatBase).toBeNull();
    expect(mapCity(w.P.bishop!).sabbatBase).toEqual({ level: 1, seenRound: null });
    expect(buildPlayerView(r.state, content, w.P.baron!).sabbat).toBeNull();
  });

  it('en förstörd bas försvinner från den som hittat den (ingen last known)', () => {
    const w = table();
    const s = edit(withBase(w.state, 'east', 1, 0), (c) => {
      c.knowledge.sabbatBases = { [w.P.pr!]: { [C('east')]: { builtRound: 0, level: 1, round: 0, source: 'test' } } };
    });
    expect(buildPlayerView(s, content, w.P.pr!).map.cities.find((c) => c.id === 'east')!.sabbatBase).not.toBeNull();
    const gone = edit(s, (c) => {
      delete c.sabbat.bases[C('east')];
    });
    expect(buildPlayerView(gone, content, w.P.pr!).map.cities.find((c) => c.id === 'east')!.sabbatBase).toBeNull();
    // En ny bas på samma plats är inte den man hittade.
    const rebuilt = withBase(gone, 'east', 2, 3);
    expect(buildPlayerView(rebuilt, content, w.P.pr!).map.cities.find((c) => c.id === 'east')!.sabbatBase).toBeNull();
  });
});

describe('Archbishopens aktioner', () => {
  it('Burn the Weak!: D4 per minion med level ≤ basens; över leveln bränns den; 1 VP per bränd', () => {
    const w = table();
    const r = run(w, { bishop: [v('burn_the_weak', { city: 'east' })] }, withBase(w.state, 'east', 2));
    const rolls = events(r, 'burn_the_weak')[0]!.data!.rolls as { minionId: string; level: number; die: number; burned: boolean }[];
    expect(rolls.map((x) => x.minionId).sort()).toEqual([w.M.gh1, w.M.gh2].sort());
    for (const x of rolls) {
      expect(x.burned).toBe(x.die > x.level);
      expect(x.minionId in r.state.minions).toBe(!x.burned);
    }
    expect(playerVp(r.state.players[w.P.bishop!]!)).toBe(rolls.filter((x) => x.burned).length);
  });

  it('Shovelhead Attack!: −2 stability, −2 MS, −25 blood flow i två ronder, 2 VP och basen till Lvl 1', () => {
    const w = table();
    const r = run(w, { bishop: [v('shovelhead_attack', { city: 'east' })] }, withBase(w.state, 'east', 3));
    expect(status(r, w.P.bishop!, 0)).toBe('resolved');
    const east = r.state.cities[C('east')]!;
    expect(east.stability).toBe(1);
    expect(east.masquerade).toBe(2);
    // Ronden har räknats upp till 2: modifiern gäller fortfarande.
    expect(cityStat(r.state, content, C('east'), 'bloodFlow')).toBe(55);
    expect(r.state.sabbat.bases[C('east')]!.level).toBe(1);
    const burned = (events(r, 'shovelhead_attack')[0]!.data!.rolls as { burned: boolean }[]).filter((x) => x.burned).length;
    expect(playerVp(r.state.players[w.P.bishop!]!)).toBe(2 + burned);
    // Kräver Lvl 3.
    const low = run(w, { bishop: [v('shovelhead_attack', { city: 'east' })] }, withBase(w.state, 'east', 2));
    expect(status(low, w.P.bishop!, 0)).toBe('rejected');
  });

  it('Spreading the Truth of Cain: −1 stability, MS och intercept i städerna med bas', () => {
    const w = table();
    const s = withBase(withBase(w.state, 'east', 1), 'south', 1);
    const r = run(w, { bishop: [v('spreading_the_truth_of_cain', { cities: ['east', 'south'] })] }, s);
    expect(r.state.cities[C('east')]).toMatchObject({ stability: 2, masquerade: 3, intercept: 1 });
    expect(r.state.cities[C('south')]).toMatchObject({ stability: 4, masquerade: 4, intercept: 2 });
  });

  it('Esbat: bleed 2X D10; med VP blir det ingen blood men 1 VP per 20', () => {
    const w = table();
    // Ventrue: Picky eater −10 gäller också Esbat (testernas standardklan är Brujah, CL1).
    const base = withBase(w.state, 'south', 2);
    const bishop = base.players[w.P.bishop!]!;
    const s = { ...base, players: { ...base.players, [w.P.bishop!]: { ...bishop, clan: 'ventrue' as const } } };
    const blood = run(w, { bishop: [v('esbat', { city: 'south', reward: 'blood' })] }, s);
    const bled = events(blood, 'bled')[0]!.data!;
    expect((bled.dice as number[]).length).toBe(4);
    expect(bled.gained).toBe(Math.max(0, (bled.drained as number) - 10));
    const vp = run(w, { bishop: [v('esbat', { city: 'south', reward: 'vp' })] }, s);
    const ev = events(vp, 'esbat_vp')[0]!.data!;
    expect(events(vp, 'bled')[0]!.data!.gained).toBe(0);
    expect(playerVp(vp.state.players[w.P.bishop!]!)).toBe(Math.floor((ev.wouldGain as number) / 20));
    expect(events(vp, 'bleed_income').filter((x) => x.playerId === w.P.bishop)).toHaveLength(0);
  });

  it('Call a Crusade!: exponerad, 250 blood, två Lvl 2-minions och +1 action nästa rond', () => {
    const w = table();
    const r = run(w, { bishop: [v('call_a_crusade', { minion1: 'ghoul', minion2: 'eye' })] });
    const p = r.state.players[w.P.bishop!]!;
    expect(p.disguise).toBeNull();
    expect(p.title).toBe('archbishop');
    // 200 + North 100 + 250.
    expect(p.blood).toBe(550);
    const mine = Object.values(r.state.minions).filter((m) => m.owner.kind === 'player' && m.owner.id === p.id);
    expect(mine.map((m) => [m.type, m.level]).sort()).toEqual([
      ['eye', 2],
      ['ghoul', 2],
    ]);
    expect(p.actionBudgetModifiers).toEqual([{ round: 2, kind: 'bonus', amount: 1, source: 'call_a_crusade' }]);
    expect(events(r, 'archbishop_exposed')[0]!.audience).toEqual({ kind: 'public' });
    // Alla ser nu en Sabbat-controller i North.
    const north = buildPlayerView(r.state, content, w.P.pr!).map.cities.find((c) => c.id === 'north')!;
    expect(north.faction).toBe('sabbat');
  });

  it('Conquer in the Name of Cain!: exponerad Archbishop flyttar och contestar', () => {
    const w = table();
    const s = edit(w.state, (c) => {
      c.players[w.P.bishop!]!.disguise = null;
    });
    const r = run(w, { bishop: [v('conquer_in_the_name_of_cain', { city: 'east' })] }, s);
    expect(status(r, w.P.bishop!, 0)).toBe('resolved');
    expect(r.state.players[w.P.bishop!]!.location).toBe('east');
    expect(r.state.cities[C('east')]!.contestants).toEqual([{ playerId: w.P.bishop, sinceRound: 1 }]);
  });

  it('en stad med Sabbat-bas räknas som granne för Conquer in the Name of Cain!', () => {
    const w = table();
    const s = withBase(
      edit(w.state, (c) => {
        c.players[w.P.bishop!]!.disguise = null;
      }),
      'isle',
      1,
    );
    const r = run(w, { bishop: [v('conquer_in_the_name_of_cain', { city: 'isle' })] }, s);
    expect(status(r, w.P.bishop!, 0)).toBe('resolved');
    expect(r.state.players[w.P.bishop!]!.location).toBe('isle');
  });
});
