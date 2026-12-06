import { describe, expect, it } from 'vitest';
import { ACTION_CATALOG, stubbedActionIds } from '../../src/catalog/registry.js';
import { resolveRound } from '../../src/round/resolve.js';
import type { RoundEvent, RoundResult, SubmittedAction } from '../../src/round/types.js';
import type { CityId, MinionId, PlayerId } from '../../src/state/ids.js';
import { cloneJson } from '../../src/state/json.js';
import { cityStat, playerVp } from '../../src/state/queries.js';
import type { GameState, Mutable } from '../../src/state/types.js';
import { assertValidState } from '../../src/state/validate.js';
import { content, e, sub, subs, v, world, type World } from '../round/fixtures.js';

const opts = { content, registry: ACTION_CATALOG };

function run(w: World, lists: Record<string, SubmittedAction[]>, state: GameState = w.state): RoundResult & { status: 'completed' } {
  const s = subs(...Object.entries(lists).map(([k, actions]) => sub(w.P[k]!, actions)));
  const r = resolveRound(state, s, 'r1', opts);
  if (r.status !== 'completed') throw new Error('väntade completed');
  assertValidState(r.state, content);
  return r;
}

const events = (r: RoundResult, kind: string): RoundEvent[] => r.resolution.events.filter((ev) => ev.kind === kind);
const status = (r: RoundResult, pid: PlayerId, i: number) => r.resolution.entries[e(pid, i)]!.status;
const mutable = (s: GameState): Mutable<GameState> => cloneJson(s) as Mutable<GameState>;
const minionAction = (actionId: string, minionId: MinionId, params?: SubmittedAction['params']): SubmittedAction => ({
  actionId,
  performer: { kind: 'minion', minionId },
  ...(params ? { params } : {}),
});
const city = (id: string) => id as CityId;
const ANARCH_IDS = ['anarch_highway', 'anarch_free_press', 'anarch_mission', 'anarch_sabotage', 'anarch_revolt', 'organize_resistance'];

describe('Anarch actions', () => {
  it('inga Anarch- eller Baron-aktioner är stubbar längre', () => {
    const stubs = stubbedActionIds();
    for (const id of [...ANARCH_IDS, 'political_hub', 'free_press_recruit']) expect(stubs).not.toContain(id);
  });

  it('Anarch Highway flyttar två egna minions till en grannstad', () => {
    const w = world(
      { b: { title: 'baron', location: 'west', controls: ['west'] } },
      { g: { owner: 'b', type: 'ghoul', location: 'west' }, h: { owner: 'b', type: 'harpy', location: 'west' } },
    );
    const r = run(w, { b: [v('anarch_highway', { minions: [w.M.g!, w.M.h!], to: 'north' })] });
    expect(status(r, w.P.b!, 0)).toBe('resolved');
    expect(r.state.minions[w.M.g!]!.location).toBe('north');
    expect(r.state.minions[w.M.h!]!.location).toBe('north');
    expect(events(r, 'minions_moved')[0]!.data!.moved).toHaveLength(2);
  });

  it('Anarch Free Press ger +2 intercept bara den här ronden', () => {
    const w = world({ b: { title: 'baron', location: 'west', controls: ['west'] } });
    const r = run(w, { b: [v('anarch_free_press', { city: 'east' })] });
    expect(events(r, 'city_buffed')[0]!.data).toMatchObject({ cityId: 'east', stat: 'intercept', amount: 2, untilEndOfRound: 1 });
    // Modifiern gällde rond 1 och är borta när nästa rond börjar (fas 5d).
    expect(cityStat(r.state, content, city('east'), 'intercept')).toBe(2);
  });

  it('Anarch Sabotage sänker Stability eller Intercept permanent, aldrig under 0', () => {
    const w = world({ b: { title: 'baron', location: 'west', controls: ['west'], blood: 200 } });
    const r = run(w, { b: [v('anarch_sabotage', { city: 'east', stat: 'stability' }), v('anarch_sabotage', { city: 'west', stat: 'intercept' })] });
    expect(r.state.cities[city('east')]!.stability).toBe(2);
    expect(r.state.cities[city('west')]!.intercept).toBe(0);
  });

  it('Anarch Mission ger minionen en andra aktion samma rond', () => {
    const w = world({ b: { title: 'baron', location: 'west', controls: ['west'] } }, { g: { owner: 'b', type: 'ghoul', location: 'east' } });
    const r = run(w, {
      b: [
        v('anarch_mission', { minionId: w.M.g! }),
        minionAction('ghoul_sabotage', w.M.g!, { stat: 'stability' }),
        minionAction('ghoul_sabotage', w.M.g!, { stat: 'stability' }),
      ],
    });
    expect([0, 1, 2].map((i) => status(r, w.P.b!, i))).toEqual(['resolved', 'resolved', 'resolved']);
    expect(r.state.cities[city('east')]!.stability).toBe(1);
  });
});

describe('Anarch Revolt', () => {
  /** Prince styr Isle (stability 1) och står där; Baronen står i South. */
  const setup = () =>
    world(
      {
        b: { title: 'baron', location: 'south', controls: ['west'], blood: 200 },
        p: { title: 'prince', location: 'isle', controls: ['isle'], blood: 100 },
      },
      {
        c1: { owner: 'p', type: 'ghoul', level: 1, location: 'isle' },
        c3: { owner: 'p', type: 'ghoul', level: 3, location: 'isle' },
      },
    );

  it('lägger en counter, gör valet, ger 1 VP och −1 masquerade', () => {
    const w = setup();
    const r = run(w, { b: [v('anarch_revolt', { city: 'isle', choice1: 'bleed' })] });
    expect(status(r, w.P.b!, 0)).toBe('resolved');
    const isle = r.state.cities[city('isle')]!;
    expect(isle.revoltCounters).toBe(1);
    expect(isle.masquerade).toBe(0);
    expect(isle.bloodFlow).toBe(30); // 40 − 10 permanent
    expect(playerVp(r.state.players[w.P.b!]!)).toBe(1);
    // Halva blood flow (20) bleeds till Baronen i fas 5b.
    expect(events(r, 'bleed_income').find((ev) => ev.playerId === w.P.b!)?.data?.amount).toBe(20);
  });

  it('misslyckas och återbetalas om stadens Stability har gått över 1 när aktionen löses', () => {
    const w = setup();
    const s = mutable(w.state);
    s.cities[city('west')]!.specials.push({
      id: 'feature-90' as never,
      key: 'anarch_political_hub',
      name: 'Anarch political hub',
      createdRound: 0,
      expiresAfterRound: null,
      data: {},
    });
    s.counters.feature = Math.max(s.counters.feature, 91);
    const r = run(
      w,
      { b: [v('political_hub', { city: 'west', target: 'isle', direction: 'raise' }), v('anarch_revolt', { city: 'isle', choice1: 'bleed' })] },
      s as GameState,
    );
    expect(status(r, w.P.b!, 1)).toBe('failed');
    expect(r.state.cities[city('isle')]!.revoltCounters).toBe(0);
    expect(r.state.players[w.P.b!]!.blood).toBe(200 + 60); // revolten återbetald, West 60 i fas 5a
  });

  it('D4 mot minions: LV3 bränns aldrig, ägaren får veta, Baronen bara antalet', () => {
    const w = setup();
    const r = run(w, { b: [v('anarch_revolt', { city: 'isle', choice1: 'burn_minions' })] });
    expect(r.state.minions[w.M.c3!]).toBeDefined();
    const burned = events(r, 'minion_burned');
    for (const ev of burned) expect(ev.audience).toEqual({ kind: 'players', ids: [w.P.p!] });
    const revolt = events(r, 'revolt')[0]!;
    expect(revolt.audience).toEqual({ kind: 'players', ids: [w.P.b!] });
    expect((revolt.data!.applied as Array<{ burned: number }>)[0]!.burned).toBe(burned.length);
  });

  it('driver ut controllern: −D100 blood nu, till en grannstad i slutet av ronden; Baronen får inte veta om hen var där', () => {
    const w = setup();
    const r = run(w, { b: [v('anarch_revolt', { city: 'isle', choice1: 'oust_ruler' })] });
    const prince = r.state.players[w.P.p!]!;
    expect(prince.location).toBe('south'); // Isles enda granne
    const ousted = events(r, 'ousted_by_revolt');
    expect(ousted).toHaveLength(1);
    expect(ousted[0]!.audience).toEqual({ kind: 'players', ids: [w.P.p!] });
    expect(JSON.stringify(events(r, 'revolt')[0]!.data)).not.toContain(w.P.p!);
  });

  it('flyttar dit och contestar: ingen blood flow till controllern', () => {
    const w = setup();
    const r = run(w, { b: [v('anarch_revolt', { city: 'isle', choice1: 'move_and_contest' })] });
    expect(r.state.players[w.P.b!]!.location).toBe('isle');
    expect(r.state.cities[city('isle')]!.contestants.map((c) => c.playerId)).toEqual([w.P.b!]);
    expect(events(r, 'city_income').some((ev) => ev.playerId === w.P.p!)).toBe(false);
  });

  it('femte countern: Baronen tar staden, 6 VP en gång, counters nollställs och −10 blood flow', () => {
    const w = setup();
    const s = mutable(w.state);
    s.cities[city('isle')]!.revoltCounters = 4;
    const choices = { choice1: 'take_control', choice2: 'ghouls', choice3: 'ghouls', choice4: 'ghouls', choice5: 'ghouls' };
    const r = run(w, { b: [v('anarch_revolt', { city: 'isle', ...choices })] }, s as GameState);
    const isle = r.state.cities[city('isle')]!;
    expect(isle.controllerId).toBe(w.P.b!);
    expect(isle.revoltCounters).toBe(0);
    expect(isle.bloodFlow).toBe(30);
    expect(r.state.players[w.P.b!]!.scoredCities).toContain('isle');
    expect(playerVp(r.state.players[w.P.b!]!)).toBe(7); // 6 för staden + 1 för revolten
    expect(events(r, 'city_lost')[0]!.audience).toEqual({ kind: 'players', ids: [w.P.p!] });
    expect(Object.values(r.state.minions).filter((m) => m.owner.kind === 'player' && m.owner.id === w.P.b!)).toHaveLength(8);
  });

  it('en dold Archbishop som tar en stad som Baron ger 3 VP till varje Sabbat-medlem', () => {
    const w = world({
      a: { title: 'archbishop', faction: 'sabbat', disguise: { title: 'baron', faction: 'anarch' }, location: 'south', controls: ['west'], blood: 200 },
      s: { title: null, faction: 'sabbat', location: 'north' },
      p: { title: 'prince', location: 'isle', controls: ['isle'] },
    });
    const st = mutable(w.state);
    st.cities[city('isle')]!.revoltCounters = 4;
    const choices = { choice1: 'take_control', choice2: 'bleed', choice3: 'bleed', choice4: 'bleed', choice5: 'bleed' };
    const r = run(w, { a: [v('anarch_revolt', { city: 'isle', ...choices })] }, st as GameState);
    expect(playerVp(r.state.players[w.P.a!]!)).toBe(4); // 3 + 1 för revolten
    expect(playerVp(r.state.players[w.P.s!]!)).toBe(3);
  });
});

describe('Organize Resistance och Anarch-specialerna', () => {
  it('bränner en minion i domänen och gör X effekter (X = level)', () => {
    const w = world({ b: { title: 'baron', location: 'west', controls: ['west'] } }, { g: { owner: 'b', type: 'ghoul', level: 2, location: 'west' } });
    const r = run(w, {
      b: [v('organize_resistance', { minionId: w.M.g!, effect1: 'anarch_stability', city1: 'west', effect2: 'special_free_press', city2: 'west' })],
    });
    expect(status(r, w.P.b!, 0)).toBe('resolved');
    expect(r.state.minions[w.M.g!]).toBeUndefined();
    const west = r.state.cities[city('west')]!;
    expect(west.stability).toBe(3);
    expect(west.specials.map((s) => s.key)).toContain('anarch_free_press');
  });

  it('gain blood: +50 blood i fas 5c och −1 masquerade', () => {
    const w = world({ b: { title: 'baron', location: 'west', controls: ['west'] } }, { g: { owner: 'b', type: 'ghoul', level: 1, location: 'west' } });
    const r = run(w, { b: [v('organize_resistance', { minionId: w.M.g!, effect1: 'gain_blood', city1: 'west' })] });
    expect(events(r, 'other_income')[0]!.data!.amount).toBe(50);
    expect(r.state.cities[city('west')]!.masquerade).toBe(1);
  });

  it('avvisas redan i utkastet om minionen har flyttat ut ur domänen tidigare i listan', () => {
    const w = world({ b: { title: 'baron', location: 'west', controls: ['west'] } }, { g: { owner: 'b', type: 'ghoul', level: 1, location: 'west' } });
    const r = run(w, {
      b: [
        minionAction('minion_move', w.M.g!, { to: 'north' }),
        v('organize_resistance', { minionId: w.M.g!, effect1: 'anarch_stability', city1: 'west' }),
      ],
    });
    expect(status(r, w.P.b!, 1)).toBe('rejected');
    expect(r.state.minions[w.M.g!]).toBeDefined();
  });

  const withSpecials = () => {
    const w = world({ b: { title: 'baron', location: 'west', controls: ['west'] } });
    const s = mutable(w.state);
    const west = s.cities[city('west')]!;
    west.specials.push(
      { id: 'feature-90' as never, key: 'anarch_political_hub', name: 'Anarch political hub', createdRound: 0, expiresAfterRound: null, data: {} },
      { id: 'feature-91' as never, key: 'anarch_free_press', name: 'Anarch free press', createdRound: 0, expiresAfterRound: null, data: {} },
    );
    s.counters.feature = Math.max(s.counters.feature, 92);
    return { w, s: s as GameState };
  };

  it('Political Hub och Free Press är gratisaktioner för den som kontrollerar staden', () => {
    const { w, s } = withSpecials();
    const r = run(
      w,
      { b: [v('political_hub', { city: 'west', target: 'east', direction: 'lower' }), v('free_press_recruit', { city: 'west', type: 'eye' })] },
      s,
    );
    expect(r.state.cities[city('east')]!.stability).toBe(2);
    const eye = Object.values(r.state.minions).find((m) => m.type === 'eye');
    expect(eye).toMatchObject({ level: 1, location: 'west' });
    // Gratis: Baronen betalar ingenting och använder inga action points.
    expect(r.state.players[w.P.b!]!.blood).toBe(100 + 60);
  });

  it('Political Hub misslyckas om spelaren inte längre kontrollerar staden', () => {
    const { w, s } = withSpecials();
    const m = mutable(s);
    m.cities[city('west')]!.controllerId = null;
    const r = run(w, { b: [v('political_hub', { city: 'west', target: 'east', direction: 'lower' })] }, m as GameState);
    expect(status(r, w.P.b!, 0)).not.toBe('resolved');
    expect(r.state.cities[city('east')]!.stability).toBe(3);
  });
});

describe('Baron-VP vid rondens start', () => {
  it('1 VP per stad utöver den första', () => {
    const w = world({ b: { title: 'baron', location: 'west', controls: ['west', 'isle', 'east'] } });
    const r = run(w, { b: [] });
    expect(playerVp(r.state.players[w.P.b!]!)).toBe(2);
    expect(events(r, 'vp_scored')[0]!.audience).toEqual({ kind: 'players', ids: [w.P.b!] });
  });

  it('inte för en Baron med en stad eller en dold Archbishop', () => {
    const w = world({
      b: { title: 'baron', location: 'west', controls: ['west'] },
      a: { title: 'archbishop', faction: 'sabbat', disguise: { title: 'baron', faction: 'anarch' }, location: 'east', controls: ['east', 'isle'] },
    });
    const r = run(w, { b: [], a: [] });
    expect(playerVp(r.state.players[w.P.b!]!)).toBe(0);
    expect(playerVp(r.state.players[w.P.a!]!)).toBe(0);
  });
});
