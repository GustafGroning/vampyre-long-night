import { describe, expect, it } from 'vitest';
import { ACTION_CATALOG, stubbedActionIds } from '../../src/catalog/registry.js';
import { resolveRound } from '../../src/round/resolve.js';
import type { RoundEvent, RoundResult, SubmittedAction } from '../../src/round/types.js';
import type { CityId, PlayerId } from '../../src/state/ids.js';
import { cloneJson } from '../../src/state/json.js';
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
const sees = (ev: RoundEvent, pid: PlayerId) => ev.audience.kind === 'public' || (ev.audience.kind === 'players' && ev.audience.ids.includes(pid));

describe('Reward Loyalty (IC1)', () => {
  it('en Prince får 1 royal privilege direkt; målet får inte veta av vem', () => {
    const w = world({ ic: { title: 'inner_circle' }, pr: { title: 'prince', royalPrivileges: 0 } });
    const r = run(w, { ic: [v('reward_loyalty', { target: w.P.pr! })] });
    expect(r.state.players[w.P.pr!]!.royalPrivileges).toBe(1);
    expect(r.state.players[w.P.ic!]!.blood).toBe(75);
    const [got] = events(r, 'loyalty_reward_received');
    expect(got!.audience).toEqual({ kind: 'players', ids: [w.P.pr!] });
    expect(got!.playerId).toBeUndefined();
    expect(got!.entryId).toBeUndefined();
  });

  it('en Justicar får 50 blood i fas 5c, utan entry-id i inkomsten', () => {
    const w = world({ ic: { title: 'inner_circle' }, ju: { title: 'justicar', blood: 100 } });
    const r = run(w, { ic: [v('reward_loyalty', { target: w.P.ju! })] });
    expect(r.state.players[w.P.ju!]!.blood).toBe(150);
    const [inc] = events(r, 'other_income').filter((ev) => ev.playerId === w.P.ju);
    expect(inc!.data).toEqual({ amount: 50, items: [{ amount: 50, source: 'reward_loyalty' }] });
  });

  it('misslyckas och återbetalas om målet inte längre är Prince eller Justicar', () => {
    const w = world({ ic: { title: 'inner_circle' }, pr: { title: 'prince' } });
    const s = cloneJson(w.state) as Mutable<GameState>;
    s.players[w.P.pr!]!.title = null;
    const r = run(w, { ic: [v('reward_loyalty', { target: w.P.pr! })] }, s as GameState);
    expect(status(r, w.P.ic!, 0)).not.toBe('resolved');
    expect(r.state.players[w.P.ic!]!.blood).toBe(100);
  });
});

describe('Fifth Tradition (IC2)', () => {
  // north (intercept 1) gränsar till east, west och south. Prince a styr north, b styr east.
  // Baron c styr west (Anarch, ingår inte). Tremere-spelaren x bleedar i east.
  const setup = () =>
    world({
      ic: { title: 'inner_circle', location: 'north' },
      a: { title: 'prince', location: 'north', controls: ['north'] },
      b: { title: 'prince', location: 'south', controls: ['east'] },
      c: { title: 'baron', location: 'south', controls: ['west'] },
      x: { title: null, location: 'east' },
      y: { title: null, location: 'west' },
    });

  it('ser aktioner i grannstaden som dess Prince ser, inte i en Anarch-stad', () => {
    const w = setup();
    const r = run(w, {
      ic: [v('fifth_tradition')],
      x: [v('watchful_eyes'), v('bleed')],
      y: [v('watchful_eyes'), v('bleed')],
    });
    const bleeds = events(r, 'action_observed').filter((ev) => ev.data!.actionId === 'bleed');
    const inEast = bleeds.filter((ev) => (ev.data!.performer as { playerId: string }).playerId === w.P.x);
    const inWest = bleeds.filter((ev) => (ev.data!.performer as { playerId: string }).playerId === w.P.y);
    expect(inEast.some((ev) => sees(ev, w.P.b!))).toBe(true);
    expect(inEast.some((ev) => sees(ev, w.P.ic!))).toBe(true);
    expect(inWest.some((ev) => sees(ev, w.P.c!))).toBe(true);
    expect(inWest.some((ev) => sees(ev, w.P.ic!))).toBe(false);
  });

  it('gäller bara aktioner som löses efter Fifth Tradition', () => {
    const w = setup();
    const r = run(w, { ic: [v('watchful_eyes'), v('fifth_tradition')], x: [v('bleed'), v('watchful_eyes')] });
    const bleed = events(r, 'action_observed').find((ev) => ev.data!.actionId === 'bleed')!;
    expect(sees(bleed, w.P.ic!)).toBe(false);
  });

  it('misslyckas utanför en Camarilla-stad', () => {
    const w = world({ ic: { title: 'inner_circle', location: 'west' }, c: { title: 'baron', controls: ['west'] } });
    const r = run(w, { ic: [v('fifth_tradition')] });
    expect(status(r, w.P.ic!, 0)).toBe('failed');
  });
});

describe('Punish Treason (IC3)', () => {
  it('målet tappar 25 blood i fas 4b, en gång per rond även från två Inner Circle', () => {
    const w = world({ i1: { title: 'inner_circle' }, i2: { title: 'inner_circle' }, pr: { title: 'prince', blood: 100 } });
    const r = run(w, {
      i1: [v('punish_treason', { target: w.P.pr! })],
      i2: [v('punish_treason', { target: w.P.pr! })],
    });
    expect(r.state.players[w.P.pr!]!.blood).toBe(75);
    const [pen] = events(r, 'treason_penalty');
    expect(pen!.phase).toBe('4b_player_end_effects');
    expect(pen!.audience).toEqual({ kind: 'players', ids: [w.P.pr!] });
    expect(JSON.stringify(pen!.data)).not.toContain(w.P.i1!);
  });

  it('blood stannar vid 0', () => {
    const w = world({ ic: { title: 'inner_circle' }, pr: { title: 'prince', blood: 10 } });
    expect(run(w, { ic: [v('punish_treason', { target: w.P.pr! })] }).state.players[w.P.pr!]!.blood).toBe(0);
  });

  it('en dold Archbishop förklädd till Camarilla kan straffas (inget avslöjas)', () => {
    const w = world({
      ic: { title: 'inner_circle' },
      ab: { title: 'archbishop', disguise: { title: 'prince', faction: 'camarilla' }, blood: 100 },
    });
    const r = run(w, { ic: [v('punish_treason', { target: w.P.ab! })] });
    expect(status(r, w.P.ic!, 0)).toBe('resolved');
    expect(r.state.players[w.P.ab!]!.blood).toBe(75);
  });
});

describe('Pardon (IC4)', () => {
  it('blood hunten tas bort i slutet av ronden, publikt', () => {
    const w = world({ ic: { title: 'inner_circle', blood: 100 }, pr: { title: 'prince' } });
    const s = cloneJson(w.state) as Mutable<GameState>;
    s.players[w.P.pr!]!.bloodHunt = { calledRound: 0 };
    const r = run(w, { ic: [v('pardon', { target: w.P.pr! })] }, s as GameState);
    expect(r.state.players[w.P.pr!]!.bloodHunt).toBeNull();
    expect(r.state.players[w.P.ic!]!.blood).toBe(75);
    const [ev] = events(r, 'blood_hunt_cancelled');
    expect(ev!.audience).toEqual({ kind: 'public' });
    expect(ev!.phase).toBe('4b_player_end_effects');
  });

  it('får benåda sig själv; två Pardon på samma mål ger ett event', () => {
    const w = world({ i1: { title: 'inner_circle' }, i2: { title: 'inner_circle' } });
    const t = cloneJson(w.state) as Mutable<GameState>;
    t.players[w.P.i1!]!.bloodHunt = { calledRound: 0 };
    const r = run(w, { i1: [v('pardon', { target: w.P.i1! })], i2: [v('pardon', { target: w.P.i1! })] }, t as GameState);
    expect(status(r, w.P.i1!, 0)).toBe('resolved');
    expect(r.state.players[w.P.i1!]!.bloodHunt).toBeNull();
    expect(events(r, 'blood_hunt_cancelled')).toHaveLength(1);
  });
});

describe('Inner Circle VP (M20, IC5)', () => {
  it('+3 VP i början av jämna ronder, inte udda; bara Inner Circle', () => {
    const w = world({ ic: { title: 'inner_circle' }, pr: { title: 'prince' } });
    // Debatternas +1 (SOC7) räknas inte här, bara titelns VP.
    const titleVp = (s: GameState, pid: PlayerId) =>
      s.players[pid]!.vpLedger.filter((x) => x.rule === 'title:inner_circle').reduce((a, x) => a + x.amount, 0);
    const r1 = run(w, {});
    expect(titleVp(r1.state, w.P.ic!)).toBe(0);
    const r2 = run(w, {}, r1.state);
    expect(titleVp(r2.state, w.P.ic!)).toBe(3);
    expect(titleVp(r2.state, w.P.pr!)).toBe(0);
    const r3 = run(w, {}, r2.state);
    expect(titleVp(r3.state, w.P.ic!)).toBe(3);
    const [ev] = events(r2, 'vp_gained');
    expect(ev!.phase).toBe('2c_other_start_effects');
    expect(ev!.audience).toEqual({ kind: 'players', ids: [w.P.ic!] });
  });
});

it('Inner Circles aktioner är inte stubbar', () => {
  const stubs = new Set(stubbedActionIds());
  for (const id of ['bottomless_wealth_of_the_camarilla', 'reward_loyalty', 'fifth_tradition', 'punish_treason', 'pardon']) {
    expect(stubs.has(id), id).toBe(false);
  }
});

it('testkartan: north gränsar till east, west och south', () => {
  const w = world({ a: { title: null } });
  expect([...w.state.cities['north' as CityId]!.adjacent].sort()).toEqual(['east', 'south', 'west']);
});
