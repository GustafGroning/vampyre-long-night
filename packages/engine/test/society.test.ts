import { describe, expect, it } from 'vitest';
import { ACTION_CATALOG } from '../src/catalog/registry.js';
import { analyzeDraft } from '../src/catalog/analyze.js';
import { createGameState } from '../src/state/create.js';
import { resolveRound } from '../src/round/resolve.js';
import { openRound, startGame, submitActions } from '../src/round/window.js';
import type { RoundResult, Submission, SubmittedAction } from '../src/round/types.js';
import type { Content } from '../src/content/index.js';
import type { CityId, PlayerId } from '../src/state/ids.js';
import { cloneJson } from '../src/state/json.js';
import { playerVp } from '../src/state/queries.js';
import type { GameState, Mutable } from '../src/state/types.js';
import { assertValidState } from '../src/state/validate.js';
import { buildPlayerView } from '../src/view/player.js';
import { createDemoRound, DEMO_PLAYERS } from '../src/demo.js';
import {
  clampVotes,
  currentDebate,
  DEBATE_LIBRARY,
  describeEffect,
  withDebate,
  type DebateTemplate,
} from '../src/society/index.js';
import { content, sub, subs, v, world, type World } from './round/fixtures.js';
import { SAMPLE_INPUT } from './fixtures.js';

const SEGREGATION = DEBATE_LIBRARY.find((t) => t.key === 'camarilla_segregation')!;
const only = (t: DebateTemplate): Content => ({ ...content, debates: [t] });
const segContent = only(SEGREGATION);

/** Värld i rond 1 med Camarilla Segregation som rondens debatt. */
function segWorld(): World {
  const w = world({
    prince: { title: 'prince', controls: ['north'], location: 'north', blood: 200 },
    inner: { title: 'inner_circle', location: 'south', blood: 200 },
    baron: { title: 'baron', controls: ['west'], location: 'west', blood: 200 },
    nobody: { title: null, faction: 'anarch', location: 'east', blood: 200 },
  });
  return { ...w, state: withDebate(w.state, segContent) };
}

function run(
  state: GameState,
  lists: Record<PlayerId, { actions?: SubmittedAction[]; votes?: Record<string, number> }>,
  c: Content = segContent,
  seed = 'r1',
): RoundResult & { status: 'completed' } {
  const s = subs(
    ...Object.entries(lists).map(([pid, l]) => sub(pid as PlayerId, l.actions ?? [], l.votes ? { votes: l.votes } : {})),
  );
  const r = resolveRound(state, s, seed, { content: c, registry: ACTION_CATALOG });
  if (r.status !== 'completed') throw new Error('väntade completed');
  assertValidState(r.state, c);
  return r;
}

const analyze = (state: GameState, pid: PlayerId, actions: SubmittedAction[], votes?: Record<string, number>, c = segContent) =>
  analyzeDraft(buildPlayerView(state, c, pid), c, { actions, royalPrivilegesToSpend: 0, ...(votes ? { votes } : {}) }, {});

describe('rondens debatt (SOC3)', () => {
  it('startGame med content skapar rond 1:s debatt; utan content ingen', () => {
    const created = createGameState(SAMPLE_INPUT, content);
    const started = startGame(created, content);
    const d = currentDebate(started)!;
    expect(d.round).toBe(1);
    expect(d.options.length).toBeGreaterThanOrEqual(2);
    expect(DEBATE_LIBRARY.map((t) => t.key)).toContain(d.templateKey);
    expect(startGame(created, content)).toEqual(started); // deterministiskt
    expect(currentDebate(startGame(created))).toBeNull();
    assertValidState(started, content);
  });

  it('nästa rond får en ny debatt i 5d, helst en mall som inte använts', () => {
    let state = startGame(createGameState(SAMPLE_INPUT, content), content);
    const used: string[] = [currentDebate(state)!.templateKey];
    for (let i = 0; i < DEBATE_LIBRARY.length - 1; i++) {
      const r = resolveRound(state, {}, `r${i}`, { content, registry: ACTION_CATALOG });
      if (r.status !== 'completed') throw new Error('paus');
      state = r.state;
      used.push(currentDebate(state)!.templateKey);
    }
    expect(new Set(used).size).toBe(DEBATE_LIBRARY.length);
  });

  it('alla mallar i biblioteket har 2–4 alternativ, unika id:n och ett Inner Circle-alternativ', () => {
    for (const t of DEBATE_LIBRARY) {
      expect(t.options.length).toBeGreaterThanOrEqual(2);
      expect(t.options.length).toBeLessThanOrEqual(4);
      expect(new Set(t.options.map((o) => o.id)).size).toBe(t.options.length);
      expect(t.options.some((o) => o.innerCircleVp)).toBe(true);
    }
  });
});

describe('röster i utkastet (SOC4)', () => {
  it('tillgängliga röster = titel + Buy Votes i listan', () => {
    const w = segWorld();
    expect(analyze(w.state, w.P.prince!, []).votes).toMatchObject({ available: 2, used: 0 });
    expect(analyze(w.state, w.P.inner!, []).votes.available).toBe(4);
    expect(analyze(w.state, w.P.nobody!, []).votes.available).toBe(1);
    const a = analyze(w.state, w.P.prince!, [v('buy_votes', { blood: 30 })], { separate: 3, maintain: 2 });
    expect(a.votes).toMatchObject({ available: 5, used: 5 });
    expect(a.canConfirm).toBe(true);
  });

  it('Elysium i egen stad ger +1 röst', () => {
    const w = segWorld();
    const s = cloneJson(w.state) as Mutable<GameState>;
    s.cities['north' as CityId]!.specials.push({ id: 'feature-90' as never, key: 'elysium', name: 'Elysium', createdRound: 0, expiresAfterRound: null, data: {} });
    s.counters.feature = 91;
    expect(analyze(s as GameState, w.P.prince!, []).votes.available).toBe(3);
    expect(buildPlayerView(s as GameState, segContent, w.P.prince!).resources.votes).toBe(3);
  });

  it('för många röster, okänt alternativ och röster utan debatt är fel', () => {
    const w = segWorld();
    const over = analyze(w.state, w.P.prince!, [], { separate: 3 });
    expect(over.canConfirm).toBe(false);
    expect(over.errors.map((e) => e.code)).toEqual(['invalid_votes']);
    expect(analyze(w.state, w.P.prince!, [], { nope: 1 }).errors[0]!.message).toMatch(/Unknown option/);
    expect(analyze(w.state, w.P.prince!, [], { separate: -1 }).canConfirm).toBe(false);
    const noDebate = world({ prince: {} });
    expect(analyze(noDebate.state, noDebate.P.prince!, [], { separate: 1 }).errors[0]!.message).toMatch(/no debate/);
  });

  it('submitActions avvisar för många röster och sparar giltiga', () => {
    const w = segWorld();
    const win = openRound(w.state, { seed: 's', deadline: 1000 });
    const bad = submitActions(win, w.state, { playerId: w.P.prince!, actions: [], royalPrivilegesToSpend: 0, votes: { separate: 9 } }, 0, { content: segContent });
    expect(bad.ok).toBe(false);
    const good = submitActions(win, w.state, { playerId: w.P.prince!, actions: [], royalPrivilegesToSpend: 0, votes: { maintain: 2 } }, 0, { content: segContent });
    expect(good.ok).toBe(true);
    expect(good.window.submissions[w.P.prince!]!.votes).toEqual({ maintain: 2 });
  });

  it('clampVotes tar bort överskottet bakifrån i alternativordning', () => {
    expect(clampVotes({ a: 2, b: 3 }, ['a', 'b'], 4)).toEqual({ a: 2, b: 2 });
    expect(clampVotes({ a: 2, b: 3 }, ['a', 'b'], 1)).toEqual({ a: 1 });
    expect(clampVotes({ a: 2, x: 5 }, ['a', 'b'], 9)).toEqual({ a: 2 });
  });
});

describe('debatten avgörs i fas 2b (SOC5–SOC8)', () => {
  it('flest röster vinner; totalsiffror publika, vem som röstade dolt', () => {
    const w = segWorld();
    const r = run(w.state, {
      [w.P.prince!]: { votes: { maintain: 2 } },
      [w.P.inner!]: { votes: { separate: 1, maintain: 3 } },
      [w.P.nobody!]: { votes: { separate: 1 } },
    });
    const d = Object.values(r.state.debates).find((x) => x.round === 1)!;
    expect(d.result).toEqual({ totals: { separate: 2, maintain: 5 }, winningOptionId: 'maintain' });
    const ev = r.resolution.events.find((e) => e.kind === 'debate_resolved')!;
    expect(ev.phase).toBe('2b_event_effects');
    expect(ev.audience).toEqual({ kind: 'public' });
    expect(ev.data).toMatchObject({ totals: { separate: 2, maintain: 5 }, winningOptionId: 'maintain', tie: false });

    const view = buildPlayerView(r.state, segContent, w.P.nobody!);
    const dv = view.debates.find((x) => x.round === 1)!;
    expect(dv.myVotes).toEqual({ separate: 1 });
    expect(JSON.stringify(view)).not.toContain(w.P.inner! + '":{"separate"');
    expect(dv.result!.totals).toEqual({ separate: 2, maintain: 5 });
    expect(dv.options[0]!.effectLines.length).toBeGreaterThan(0);
  });

  it('lika röster avgörs deterministiskt med rondens seed', () => {
    const w = segWorld();
    const lists = { [w.P.prince!]: { votes: { separate: 2 } }, [w.P.baron!]: {}, [w.P.nobody!]: { votes: { maintain: 1 } }, [w.P.inner!]: { votes: { maintain: 1 } } };
    const a = run(w.state, lists, segContent, 'x');
    const b = run(w.state, lists, segContent, 'x');
    const da = Object.values(a.state.debates).find((x) => x.round === 1)!;
    expect(da.result!.totals).toEqual({ separate: 2, maintain: 2 });
    expect(da.result).toEqual(Object.values(b.state.debates).find((x) => x.round === 1)!.result);
    expect(a.resolution.events.find((e) => e.kind === 'debate_resolved')!.data!.tie).toBe(true);
  });

  it('en struken Buy Votes ger inga röster: rösterna klampas', () => {
    const w = segWorld();
    const s = cloneJson(w.state) as Mutable<GameState>;
    s.players[w.P.nobody!]!.blood = 5;
    // Listan säger 2 röster (1 + Buy Votes 10) men Buy Votes stryks: råd saknas.
    const r = run(s as GameState, { [w.P.nobody!]: { actions: [v('buy_votes', { blood: 10 })], votes: { separate: 2 } } });
    const d = Object.values(r.state.debates).find((x) => x.round === 1)!;
    expect(d.votes[w.P.nobody!]).toEqual({ separate: 1 });
  });

  it('YES: Camarilla betalar +10 för Move i 3 ronder; andra betalar +10 in i Camarilla-städer för alltid', () => {
    const w = segWorld();
    // Utan mallar skapas ingen ny debatt i 5d, så bara rond 1:s utfall påverkar.
    const none = { ...content, debates: [] };
    const r1 = run(w.state, { [w.P.inner!]: { votes: { separate: 4 } } }, none);
    const s2 = r1.state;
    expect(s2.round).toBe(2);
    // Inner Circle får +1 VP när alternativet med innerCircleVp vinner.
    expect(playerVp(s2.players[w.P.inner!]!) - playerVp(w.state.players[w.P.inner!]!)).toBe(1);

    const moveCost = (st: GameState, pid: PlayerId, to: string) =>
      analyze(st, pid, [v('move', { to })], undefined, segContent).entries[0]!.cost;
    // Prince (Camarilla): 10 + 10.
    expect(moveCost(s2, w.P.prince!, 'east')).toBe(20);
    // Baron (Anarch) i West: in i North (Camarilla) +10, in i South (okontrollerad) normalt.
    expect(moveCost(s2, w.P.baron!, 'north')).toBe(20);
    expect(moveCost(s2, w.P.baron!, 'south')).toBe(10);

    const view = buildPlayerView(s2, segContent, w.P.baron!);
    expect(view.societyEffects).toHaveLength(2);
    expect(view.societyEffects.find((e) => e.expiresAfterRound === null)!.text).toMatch(/Cities: North/);

    // Efter rond 4 har 3-rondseffekten gått ut; den permanenta finns kvar.
    let st = s2;
    for (const seed of ['r2', 'r3', 'r4']) st = run(st, {}, none, seed).state;
    expect(st.round).toBe(5);
    expect(moveCost(st, w.P.prince!, 'east')).toBe(10);
    expect(moveCost(st, w.P.baron!, 'north')).toBe(20);
    expect(Object.values(st.effects).filter((e) => e.key === 'society:action_cost')).toHaveLength(1);
  });

  it('NO: Camarilla-städer −1 stability direkt; Move gratis för Camarilla från nästa rond', () => {
    const w = segWorld();
    const before = w.state.cities['north' as CityId]!.stability;
    const r1 = run(w.state, {
      [w.P.prince!]: { actions: [v('move', { to: 'east' })], votes: { maintain: 2 } },
    });
    expect(r1.state.cities['north' as CityId]!.stability).toBe(before - 1);
    expect(r1.state.cities['west' as CityId]!.stability).toBe(w.state.cities['west' as CityId]!.stability);
    // Rondens egen Move var redan betald i 1a.
    expect(r1.resolution.events.find((e) => e.kind === 'actions_paid' && e.playerId === w.P.prince!)!.data!.amount).toBe(10);
    const a = analyze(r1.state, w.P.prince!, [v('move', { to: 'south' })]);
    expect(a.entries[0]!.cost).toBe(0);
    // Inget Inner Circle-VP för det här alternativet.
    expect(playerVp(r1.state.players[w.P.inner!]!)).toBe(playerVp(w.state.players[w.P.inner!]!));
  });

  it('blood-effekter träffar efter skenbar titel och går inte under 0', () => {
    const tithe = DEBATE_LIBRARY.find((t) => t.key === 'tithe_for_the_tower')!;
    const c = only(tithe);
    const w = world({
      prince: { title: 'prince', controls: ['north'], blood: 10 },
      bishop: { title: 'archbishop', disguise: { title: 'prince', faction: 'camarilla' }, controls: ['east'], location: 'east', blood: 100 },
      inner: { title: 'inner_circle', location: 'south' },
    });
    const state = withDebate(w.state, c);
    const r = run(state, { [w.P.inner!]: { votes: { princes_pay: 4 } } }, c);
    // Inkomsten i fas 5 kommer efteråt, så titta på debattens blood-events.
    const paid = (pid: PlayerId) => r.resolution.events.find((e) => e.kind === 'society_blood' && e.playerId === pid)?.data?.amount;
    expect(paid(w.P.prince!)).toBe(-10);
    expect(paid(w.P.bishop!)).toBe(-25);
    expect(paid(w.P.inner!)).toBeUndefined();
  });
});

describe('texter', () => {
  it('effektraderna är läsbar engelska', () => {
    const [sep, mtn] = SEGREGATION.options;
    expect(sep!.effects.map(describeEffect)).toEqual([
      'Move costs non-Camarilla vampires 10 more blood to move into one of the Camarilla cities (permanent).',
      'Move costs Camarilla vampires 10 more blood for 3 rounds, starting next round.',
    ]);
    expect(mtn!.effects.map(describeEffect)).toEqual([
      'All Camarilla cities lose 1 stability.',
      'Move is free for Camarilla vampires for 3 rounds, starting next round.',
    ]);
  });
});

describe('demo', () => {
  it('demorondens debatt är avgjord och rond 2 har en ny', () => {
    const { state } = createDemoRound();
    const view = buildPlayerView(state, content, DEMO_PLAYERS.prince);
    expect(view.debates.find((d) => d.round === 1)!.result).not.toBeNull();
    expect(view.debates.find((d) => d.round === 2)!.result).toBeNull();
  });
});

// Typkontroll: Submission bär röster.
const _s: Submission = { playerId: 'p' as PlayerId, actions: [], royalPrivilegesToSpend: 0, locked: false, updatedAt: 0, votes: { a: 1 } };
void _s;
