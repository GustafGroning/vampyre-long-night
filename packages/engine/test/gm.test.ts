import { describe, expect, it } from 'vitest';
import { ACTION_CATALOG } from '../src/catalog/registry.js';
import { resolveRound, STRUCK_BY_GM } from '../src/round/resolve.js';
import type { RoundResult } from '../src/round/types.js';
import { playerVp } from '../src/state/queries.js';
import type { GameState } from '../src/state/types.js';
import { assertValidState } from '../src/state/validate.js';
import { buildPlayerView } from '../src/view/player.js';
import {
  applyGmAdjustments,
  buildRoundRundown,
  gmCitySummaries,
  gmCombatSummaries,
  gmPlayerSummaries,
  validateGmAdjustments,
} from '../src/gm/index.js';
import {
  currentDebate,
  DEBATE_LIBRARY,
  debateSchedule,
  scheduleDebate,
  validateDebateTemplate,
  withDebate,
  type DebateTemplate,
} from '../src/society/index.js';
import { content, sub, subs, v, world } from './round/fixtures.js';

const done = (r: RoundResult) => {
  if (r.status !== 'completed') throw new Error('väntade completed');
  return r;
};

function moveWorld() {
  return world({
    prince: { title: 'prince', controls: ['north'], location: 'north', blood: 200 },
    baron: { title: 'baron', controls: ['west'], location: 'west', blood: 200 },
  });
}

describe('GM stryker en rad (G3)', () => {
  it('strukna rader betalas inte och loggas som struck', () => {
    const w = moveWorld();
    const s = subs(sub(w.P.prince!, [v('move', { to: 'east' })]));
    const normal = done(resolveRound(w.state, s, 'seed', { content, registry: ACTION_CATALOG }));
    const struck = done(resolveRound(w.state, s, 'seed', { content, registry: ACTION_CATALOG, struck: [`${w.P.prince}#0`] }));
    expect(normal.state.players[w.P.prince!]!.location).toBe('east');
    expect(struck.state.players[w.P.prince!]!.location).toBe('north');
    const rej = struck.resolution.events.find((e) => e.kind === 'action_rejected')!;
    expect(rej.data).toMatchObject({ index: 0, reason: STRUCK_BY_GM, struck: true });
    expect(struck.resolution.entries[`${w.P.prince}#0`]!.paid).toBe(0);
    assertValidState(struck.state, content);
  });
});

describe('rättelser (G4)', () => {
  it('lägger på blood, VP, plats och stadsvärden med events till rätt publik', () => {
    const w = moveWorld();
    const pid = w.P.prince!;
    const r = done(resolveRound(w.state, {}, 'seed', { content, registry: ACTION_CATALOG }));
    const before = r.state.players[pid]!;
    const out = applyGmAdjustments(
      r.state,
      1,
      [
        { kind: 'blood', playerId: pid, amount: -1000, note: 'Wrong bleed' },
        { kind: 'vp', playerId: pid, amount: 2, note: 'Missed VP' },
        { kind: 'location', playerId: pid, cityId: 'south', note: '' },
        { kind: 'city_stat', cityId: 'west', stat: 'stability', value: 1, note: 'Riots' },
        { kind: 'city_controller', cityId: 'west', playerId: null, note: '' },
      ],
      r.resolution.events.length,
      content,
    );
    const p = out.state.players[pid]!;
    expect(p.blood).toBe(0); // aldrig under 0
    expect(playerVp(p)).toBe(playerVp(before) + 2);
    expect(p.location).toBe('south');
    expect(out.state.cities['west' as never]).toMatchObject({ stability: 1, controllerId: null, influence: 0 });
    expect(out.events.map((e) => e.seq)).toEqual([0, 1, 2, 3, 4].map((i) => r.resolution.events.length + i));
    expect(out.events[0]!.audience).toEqual({ kind: 'players', ids: [pid] });
    expect(out.events[0]!.data).toMatchObject({ amount: -before.blood, note: 'Wrong bleed' });
    expect(out.events[3]!.audience).toEqual({ kind: 'public' });
    assertValidState(out.state, content);
    // Rättelsen syns för spelaren själv, inte för andra.
    const own = buildPlayerView(out.state, content, pid, { events: out.events });
    const other = buildPlayerView(out.state, content, w.P.baron!, { events: out.events });
    expect(JSON.stringify(own)).toContain('Wrong bleed');
    expect(JSON.stringify(other)).not.toContain('Wrong bleed');
  });

  it('avvisar okända mål och felaktiga värden', () => {
    const w = moveWorld();
    const errs = validateGmAdjustments(
      w.state,
      [
        { kind: 'blood', playerId: 'player-99', amount: 5, note: '' },
        { kind: 'vp', playerId: w.P.prince!, amount: 0, note: '' },
        { kind: 'city_stat', cityId: 'north', stat: 'stability', value: 99, note: '' },
        { kind: 'location', playerId: w.P.prince!, cityId: 'atlantis', note: '' },
      ],
      content,
    );
    expect(errs).toHaveLength(4);
    expect(() => applyGmAdjustments(w.state, 1, [{ kind: 'blood', playerId: 'x', amount: 1, note: '' }], 0, content)).toThrow();
  });
});

describe('genomgång av ronden (G5)', () => {
  it('visar varje rad med status, val och events', () => {
    const w = moveWorld();
    const s = subs(sub(w.P.prince!, [v('move', { to: 'east' }), v('move', { to: 'atlantis' })]));
    const r = done(resolveRound(w.state, s, 'seed', { content, registry: ACTION_CATALOG }));
    const rd = buildRoundRundown(r.state, 1, s, r.resolution.events, content);
    const prince = rd.players.find((p) => p.playerId === w.P.prince)!;
    expect(prince.submitted).toBe(true);
    expect(prince.entries[0]).toMatchObject({ slot: 1, actionName: 'Move', status: 'resolved', performer: 'Vampire' });
    expect(prince.entries[0]!.params).toEqual([{ key: 'To', value: 'East' }]);
    expect(prince.entries[0]!.events.map((e) => e.kind)).toEqual(['moved', 'action_resolved']);
    expect(prince.entries[1]!.status).toBe('rejected');
    expect(prince.entries[1]!.reason).toBeTruthy();
    const baron = rd.players.find((p) => p.playerId === w.P.baron)!;
    expect(baron.submitted).toBe(false);
    expect(rd.general.some((e) => e.kind === 'round_advanced')).toBe(true);
  });

  it('sammanfattningar visar sann identitet', () => {
    const w = world({ arch: { title: 'archbishop', disguise: { title: 'prince', faction: 'camarilla' }, controls: ['north'] } });
    const [s] = gmPlayerSummaries(w.state, content);
    expect(s).toMatchObject({ faction: 'sabbat', title: 'archbishop', disguise: 'prince', controls: ['North'] });
    expect(gmCitySummaries(w.state).find((c) => c.cityId === 'north')!.controller).toBe('arch');
    expect(gmCombatSummaries(w.state)).toEqual([]);
  });
});

const CUSTOM: DebateTemplate = {
  key: 'gm_custom',
  title: 'Blood Tax',
  text: 'Should the Barons pay?',
  fromRulebook: false,
  options: [
    { id: 'yes', name: 'Yes', text: 'Barons pay.', innerCircleVp: true, effects: [{ kind: 'blood', amount: -10, who: { titles: ['baron'] } }] },
    { id: 'no', name: 'No', text: 'Nothing happens.', innerCircleVp: false, effects: [] },
  ],
};

describe('GM:s schema för Vampiric Society (G9–G10)', () => {
  it('validerar egna debatter', () => {
    expect(validateDebateTemplate(CUSTOM)).toEqual([]);
    for (const t of DEBATE_LIBRARY) expect(validateDebateTemplate(t)).toEqual([]);
    expect(validateDebateTemplate({ ...CUSTOM, options: [CUSTOM.options[0]!] })).toContain('A debate has 2–4 options');
    expect(
      validateDebateTemplate({ ...CUSTOM, options: CUSTOM.options.map((o) => ({ ...o, innerCircleVp: false })) }),
    ).toContain('One option must give the Inner Circle 1 VP');
    const bad = { ...CUSTOM, options: [{ ...CUSTOM.options[0]!, effects: [{ kind: 'action_cost', actionId: 'nope', actionName: 'x', amount: 1, who: {}, rounds: 0 }] }, CUSTOM.options[1]!] } as unknown as DebateTemplate;
    expect(validateDebateTemplate(bad)).toHaveLength(2);
  });

  it('byter rondens debatt och lägger kommande i schemat', () => {
    const w = moveWorld();
    const state = withDebate(w.state, content);
    const now = scheduleDebate(state, 1, CUSTOM, content);
    if (!now.ok) throw new Error(now.errors.join());
    expect(currentDebate(now.state)!.title).toBe('Blood Tax');
    expect(Object.values(now.state.debates).filter((d) => d.round === 1)).toHaveLength(1);
    const later = scheduleDebate(now.state, 2, { ...CUSTOM, title: 'Round two' }, content);
    if (!later.ok) throw new Error(later.errors.join());
    expect(debateSchedule(later.state).map((x) => x.round)).toEqual([1, 2]);
    assertValidState(later.state, content);

    const r = done(resolveRound(later.state, subs(sub(w.P.baron!, [], { votes: { yes: 1 } })), 'seed', { content, registry: ACTION_CATALOG }));
    expect(r.state.round).toBe(2);
    expect(currentDebate(r.state)!.title).toBe('Round two');

    // Schemat syns aldrig för spelare.
    const view = JSON.stringify(buildPlayerView(later.state, content, w.P.prince!));
    expect(view).not.toContain('Round two');
    expect(view).not.toContain('debateSchedule');
  });

  it('tar bort ur schemat och vägrar fel ronder', () => {
    const w = moveWorld();
    const s1 = scheduleDebate(w.state, 3, CUSTOM, content) as { ok: true; state: GameState };
    const s2 = scheduleDebate(s1.state, 3, null, content) as { ok: true; state: GameState };
    expect(debateSchedule(s2.state)).toEqual([]);
    expect(scheduleDebate(w.state, 0, CUSTOM, content).ok).toBe(false);
    expect(scheduleDebate(w.state, 99, CUSTOM, content).ok).toBe(false);
  });
});
