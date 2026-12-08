import { describe, expect, it } from 'vitest';
import { analyzeDraft } from '../../src/catalog/analyze.js';
import { ACTION_CATALOG, stubbedActionIds } from '../../src/catalog/registry.js';
import { resolveRound } from '../../src/round/resolve.js';
import type { RoundEvent, RoundResult, SubmittedAction } from '../../src/round/types.js';
import type { PlayerId } from '../../src/state/ids.js';
import { cloneJson } from '../../src/state/json.js';
import { playerStat } from '../../src/state/queries.js';
import type { GameState, Mutable } from '../../src/state/types.js';
import { assertValidState } from '../../src/state/validate.js';
import { buildPlayerView } from '../../src/view/player.js';
import { nextParam } from '../../src/catalog/analyze.js';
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
const grow = (...ups: (string | [string, string])[]): SubmittedAction => {
  const params: Record<string, string | number> = { count: ups.length };
  ups.forEach((u, i) => {
    if (Array.isArray(u)) {
      params[`upgrade_${i + 1}`] = u[0];
      params[`discipline_${i + 1}`] = u[1];
    } else params[`upgrade_${i + 1}`] = u;
  });
  return v('grow_in_power', params);
};

describe('Grow in Power: effekten', () => {
  it('köper flera uppgraderingar i en aktion: 50 blood per EXP, permanent stat, disciplin, EXP räknas', () => {
    const w = world({ a: { title: null, blood: 300 } });
    const r = run(w, { a: [grow('greater_strength', ['extra_discipline', 'auspex'], 'unseen')] });
    const p = r.state.players[w.P.a!]!;
    expect(p.blood).toBe(300 - 50 * 5);
    expect(p.exp.spentTotal).toBe(5);
    expect(p.disciplines.auspex).toBe('basic');
    // Permanent: gäller även nästa rond.
    expect(playerStat(r.state, content, w.P.a!, 'strength')).toBe(1);
    expect(playerStat(r.state, content, w.P.a!, 'stealth')).toBe(1);
    const [ev] = events(r, 'exp_spent');
    expect(ev!.audience).toEqual({ kind: 'players', ids: [w.P.a!] });
    expect(ev!.data).toMatchObject({ exp: 5, spentTotal: 5 });
  });

  it('samma stat-uppgradering i flera köp läggs på samma källa; max 3 (gd:857)', () => {
    const w = world({ a: { title: null, blood: 1000 } });
    const r = run(w, { a: [grow('eyes_of_the_night', 'eyes_of_the_night', 'eyes_of_the_night')] });
    const p = r.state.players[w.P.a!]!;
    expect(p.modifiers.filter((m) => m.source === 'exp:eyes_of_the_night')).toEqual([
      { stat: 'intercept', amount: 3, source: 'exp:eyes_of_the_night', expiresAfterRound: null },
    ]);
    const r2 = run(w, { a: [grow('eyes_of_the_night')] }, r.state);
    expect(status(r2, w.P.a!, 0)).toBe('rejected');
    expect(r2.state.players[w.P.a!]!.blood).toBe(r.state.players[w.P.a!]!.blood);
  });

  it('bemästrar en disciplin som lärs i samma aktion (som K7 vid skapandet)', () => {
    const w = world({ a: { title: null, blood: 200 } });
    const r = run(w, { a: [grow(['extra_discipline', 'potence'], ['mastered_discipline', 'potence'])] });
    expect(r.state.players[w.P.a!]!.disciplines.potence).toBe('mastered');
  });

  it('taket 12 EXP per kampanj (gd:861): över taket stryks entryn och inget betalas', () => {
    const w = world({ a: { title: null, blood: 1000 } });
    const s = cloneJson(w.state) as Mutable<GameState>;
    s.players[w.P.a!]!.exp.spentTotal = 11;
    const r = run(w, { a: [grow('unseen')] }, s as GameState);
    // Analysen i fas 1a stryker entryn redan innan den betalas.
    expect(status(r, w.P.a!, 0)).toBe('rejected');
    expect(r.state.players[w.P.a!]!.blood).toBe(1000);
    expect(r.state.players[w.P.a!]!.exp.spentTotal).toBe(11);
  });

  it('My treasure drar en artefakt ur poolen; tom pool = misslyckad aktion', () => {
    const w = world({ a: { title: null, blood: 200 } }, {}, { artifactPool: ['black_gloves', 'ivory_bow'] });
    const r = run(w, { a: [grow('my_treasure')] });
    const mine = Object.values(r.state.artifacts).filter((a) => a.holder.kind === 'player' && a.holder.id === w.P.a!);
    expect(mine).toHaveLength(1);
    expect(events(r, 'exp_spent')[0]!.data!.artifacts).toEqual([{ artifactId: mine[0]!.id, definition: mine[0]!.definition }]);

    const empty = world({ a: { title: null, blood: 200 } });
    const r2 = run(empty, { a: [grow('my_treasure')] });
    expect(status(r2, empty.P.a!, 0)).toBe('failed');
    expect(r2.state.players[empty.P.a!]!.blood).toBe(200);
  });

  it('en disciplin man redan har kan inte läras igen', () => {
    const w = world({ a: { title: null, blood: 200 } });
    const s = cloneJson(w.state) as Mutable<GameState>;
    s.players[w.P.a!]!.disciplines.auspex = 'basic';
    const r = run(w, { a: [grow(['extra_discipline', 'auspex'])] }, s as GameState);
    expect(status(r, w.P.a!, 0)).toBe('rejected');
  });

  it('är inte längre en stubb', () => {
    expect(stubbedActionIds()).not.toContain('grow_in_power');
  });
});

describe('Grow in Power: valen i utkastet', () => {
  it('visar alla uppgraderingar med kostnad; de som inte går att köpa har ett skäl', () => {
    const w = world({ a: { title: null, blood: 1000 } });
    const s = cloneJson(w.state) as Mutable<GameState>;
    s.players[w.P.a!]!.exp.spentTotal = 11;
    const view = buildPlayerView(s as GameState, content, w.P.a!);
    const list = [v('grow_in_power', { count: 1 })];
    const req = nextParam(view, content, list, 0)!;
    expect(req.key).toBe('upgrade_1');
    const byKey = Object.fromEntries(req.options!.map((o) => [o.value, o]));
    expect(Object.keys(byKey)).toHaveLength(6);
    expect(byKey.unseen!.disabledReason).toMatch(/1 EXP left/);
    expect(byKey.my_treasure!.disabledReason).toBeUndefined();
    expect(byKey.my_treasure!.hint).toMatch(/^1 EXP, 50 blood/);
  });

  it('räknar in tidigare Grow in Power i listan: samma disciplin två gånger går inte, kostnaden följer köpen', () => {
    const w = world({ a: { title: null, blood: 1000 } });
    const view = buildPlayerView(w.state, content, w.P.a!);
    const first = grow(['extra_discipline', 'auspex'], 'unseen');
    const req = nextParam(view, content, [first, v('grow_in_power', { count: 1, upgrade_1: 'extra_discipline' })], 1)!;
    expect(req.key).toBe('discipline_1');
    expect(req.options!.map((o) => o.value)).not.toContain('auspex');

    const a = analyzeDraft(view, content, { actions: [first], royalPrivilegesToSpend: 0 }, {});
    expect(a.entries[0]!.cost).toBe(150);
    expect(a.entries[0]!.complete).toBe(true);
  });

  it('lämnar plats för senare köp: med 2 EXP kvar och 2 köp kostar första högst 1', () => {
    const w = world({ a: { title: null, blood: 1000 } });
    const s = cloneJson(w.state) as Mutable<GameState>;
    s.players[w.P.a!]!.exp.spentTotal = 10;
    const view = buildPlayerView(s as GameState, content, w.P.a!);
    const req = nextParam(view, content, [v('grow_in_power', { count: 2 })], 0)!;
    const enabled = req.options!.filter((o) => !o.disabledReason).map((o) => o.value);
    expect(enabled).toEqual(['extra_discipline', 'my_treasure']);
  });
});
