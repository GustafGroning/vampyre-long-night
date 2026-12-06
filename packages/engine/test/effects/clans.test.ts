import { describe, expect, it } from 'vitest';
import { ACTION_CATALOG } from '../../src/catalog/registry.js';
import { analyzeDraft, nextParam } from '../../src/catalog/analyze.js';
import { MASTERS_OF_SHADOWS_PARAM } from '../../src/catalog/clans.js';
import { clanHuntModifier, clanStealthBonus } from '../../src/effects/clans.js';
import { resolveRound } from '../../src/round/resolve.js';
import type { RoundEvent, RoundResult, SubmittedAction } from '../../src/round/types.js';
import { createRng } from '../../src/rng.js';
import { createGameState, drawObsession } from '../../src/state/create.js';
import { SAMPLE_INPUT } from '../fixtures.js';
import { takeId, type ArtifactId, type CityId, type PlayerId } from '../../src/state/ids.js';
import { cloneJson } from '../../src/state/json.js';
import { domainCityIds, playerStat } from '../../src/state/queries.js';
import type { Artifact, GameState, Mutable } from '../../src/state/types.js';
import { assertValidState } from '../../src/state/validate.js';
import { buildPlayerView } from '../../src/view/player.js';
import { content, m, sub, subs, v, world, type World } from '../round/fixtures.js';

const opts = { content, registry: ACTION_CATALOG };

function run(
  w: World,
  lists: Record<string, SubmittedAction[]>,
  state: GameState = w.state,
  seed = 'r1',
): RoundResult & { status: 'completed' } {
  const s = subs(...Object.keys(w.P).map((k) => sub(w.P[k]!, lists[k] ?? [])));
  const r = resolveRound(state, s, seed, opts);
  if (r.status !== 'completed') throw new Error('väntade completed');
  assertValidState(r.state, content);
  return r;
}

const events = (r: RoundResult, kind: string): RoundEvent[] => r.resolution.events.filter((ev) => ev.kind === kind);
const blood = (r: RoundResult & { status: 'completed' }, pid: PlayerId): number => r.state.players[pid]!.blood;
const mutate = (w: World, f: (s: Mutable<GameState>) => void): GameState => {
  const s = cloneJson(w.state) as Mutable<GameState>;
  f(s);
  return s as GameState;
};
const keyed = (a: SubmittedAction, key: string): SubmittedAction => ({ ...a, key });

describe('blood i slutet av ronden (fas 4b) och Ventrue wealth (5c)', () => {
  it('Ventrue wealth: +10 i fas 5c, bara spelaren ser det', () => {
    const w = world({ a: { clan: 'ventrue' }, b: {} });
    const r = run(w, {});
    expect(blood(r, w.P.a!)).toBe(110);
    expect(blood(r, w.P.b!)).toBe(100);
    const [ev] = events(r, 'clan_income');
    expect(ev).toMatchObject({ phase: '5c_other_income', audience: { kind: 'players', ids: [w.P.a!] } });
  });

  it('Decadence: −5 varje rond, aldrig under 0', () => {
    const w = world({ a: { clan: 'ministry' }, b: { clan: 'ministry', blood: 3 } });
    const r = run(w, {});
    expect(blood(r, w.P.a!)).toBe(95);
    expect(blood(r, w.P.b!)).toBe(0);
  });

  it('A need for speed: −5 om vampyren inte gjorde Move eller Sail', () => {
    const w = world({ a: { clan: 'ravnos', title: null }, b: { clan: 'ravnos', title: null } });
    const r = run(w, { b: [v('move', { to: 'east' })] });
    expect(blood(r, w.P.a!)).toBe(95);
    expect(blood(r, w.P.b!)).toBe(90); // Move kostar 10, ingen förlust
  });

  it('Bound by earth: utan titel ingen domän (−10); en Prince i sin stad förlorar inget', () => {
    const w = world({
      a: { clan: 'tzimisce', title: null },
      p: { clan: 'tzimisce', title: 'prince', controls: ['north'] },
      q: { clan: 'tzimisce', title: 'prince' },
    });
    expect(domainCityIds(w.state, content, w.P.a!)).toEqual([]);
    const r = run(w, {});
    expect(blood(r, w.P.a!)).toBe(90);
    expect(blood(r, w.P.q!)).toBe(90);
    // p får dessutom stadens inkomst; dra bort den.
    const income = events(r, 'city_income').find((e) => e.playerId === w.P.p!)!.data!.amount as number;
    expect(blood(r, w.P.p!)).toBe(100 + income);
  });

  it('Obsession: −10 om artefakten inte är ens egen (eller en egen minions)', () => {
    const w = world({ a: { clan: 'toreador' }, b: {} }, { gh: { owner: 'a' } });
    const withArtifact = (holder: Artifact['holder']) =>
      mutate(w, (s) => {
        const id = takeId(s.counters, 'artifact');
        s.artifacts[id] = { id, definition: 'black_gloves', holder, boundDiscipline: null };
        s.players[w.P.a!]!.obsession = { kind: 'artifact', id };
      });
    // Ghoulen kostar 5 i upkeep.
    expect(blood(run(w, {}, withArtifact({ kind: 'player', id: w.P.b! })), w.P.a!)).toBe(85);
    expect(blood(run(w, {}, withArtifact({ kind: 'player', id: w.P.a! })), w.P.a!)).toBe(95);
    expect(blood(run(w, {}, withArtifact({ kind: 'minion', id: w.M.gh! })), w.P.a!)).toBe(95);
  });
});

describe('Obsession dras när kampanjen skapas', () => {
  const art = (id: string, holder: Artifact['holder']): Artifact => ({
    id: id as ArtifactId,
    definition: 'black_gloves',
    holder,
    boundDiscipline: null,
  });
  const me = 'player-1' as PlayerId;

  it('aldrig en egen artefakt; artefakter i spel före poolen', () => {
    const arts = {
      'artifact-1': art('artifact-1', { kind: 'player', id: me }),
      'artifact-2': art('artifact-2', { kind: 'pool' }),
      'artifact-3': art('artifact-3', { kind: 'player', id: 'player-2' as PlayerId }),
    } as Record<ArtifactId, Artifact>;
    for (let i = 0; i < 10; i++) {
      expect(drawObsession(arts, me, createRng(`s${i}`))).toEqual({ kind: 'artifact', id: 'artifact-3' });
    }
  });

  it('poolen om inget annat finns, null om inget alls', () => {
    const pool = { 'artifact-2': art('artifact-2', { kind: 'pool' }) } as Record<ArtifactId, Artifact>;
    expect(drawObsession(pool, me, createRng('x'))).toEqual({ kind: 'artifact', id: 'artifact-2' });
    expect(drawObsession({} as Record<ArtifactId, Artifact>, me, createRng('x'))).toBeNull();
  });
});

describe('Madness of prophecy och Prophecy of madness (Malkavian)', () => {
  it('flyttar ibland till en grannstad, deterministiskt per seed', () => {
    const w = world({ a: { clan: 'malkavian', title: null } });
    let moved = 0;
    for (let i = 0; i < 40; i++) {
      const r = run(w, {}, w.state, `seed-${i}`);
      const again = run(w, {}, w.state, `seed-${i}`);
      expect(again.state.players[w.P.a!]!.location).toBe(r.state.players[w.P.a!]!.location);
      const ev = events(r, 'madness_moved')[0];
      if (!ev) {
        expect(r.state.players[w.P.a!]!.location).toBe('north');
        continue;
      }
      moved += 1;
      expect(w.state.cities['north' as CityId]!.adjacent).toContain(ev.data!.to);
      expect(r.state.players[w.P.a!]!.location).toBe(ev.data!.to);
      expect(ev.audience).toEqual({ kind: 'players', ids: [w.P.a!] });
    }
    // 25 %: av 40 seeds ska några flytta och de flesta inte.
    expect(moved).toBeGreaterThan(2);
    expect(moved).toBeLessThan(25);
  });

  it('Prophecy: en uppgift om någon annan varje rond, bara till Malkavianen', () => {
    const w = world({ a: { clan: 'malkavian', title: null }, b: { location: 'east' } });
    const r = run(w, { b: [v('watchful_eyes')] });
    const evs = events(r, 'prophecy');
    expect(evs).toHaveLength(1);
    expect(evs[0]!.audience).toEqual({ kind: 'players', ids: [w.P.a!] });
    const fact = evs[0]!.data!.fact as { kind: string; playerId?: string };
    expect(['player_location', 'player_blood', 'player_vp', 'action_taken']).toContain(fact.kind);
    expect(fact.playerId).toBe(w.P.b!);
  });

  it('Prophecy: en artefakt-uppgift blir kunskap i Artifacts-fliken', () => {
    const w = world({ a: { clan: 'malkavian', title: null, status: 'torpor' }, b: { status: 'torpor' } });
    const s = mutate(w, (st) => {
      const id = takeId(st.counters, 'artifact');
      st.artifacts[id] = { id, definition: 'black_gloves', holder: { kind: 'player', id: w.P.b! }, boundDiscipline: null };
    });
    let learned = 0;
    for (let i = 0; i < 30; i++) {
      const r = run(w, {}, s, `p-${i}`);
      const fact = events(r, 'prophecy')[0]!.data!.fact as { kind: string };
      if (fact.kind === 'artifact_holder') {
        learned += 1;
        expect(r.state.knowledge.artifacts[w.P.a!]?.['artifact-1' as ArtifactId]?.source).toBe('prophecy_of_madness');
      }
    }
    expect(learned).toBeGreaterThan(0);
  });
});

describe('Necromancers (Hecata)', () => {
  it('en minion som dör ger en Lvl 1 Ghoul i vampyrens stad', () => {
    const w = world(
      { a: { clan: 'hecata', title: null, location: 'east' } },
      { h: { owner: 'a', type: 'harpy', level: 1, location: 'north' } },
    );
    // North har inga specials i testkartan; lägg till en så att Suicide Mission har ett mål.
    const s = mutate(w, (st) => {
      st.cities['north' as CityId]!.specials.push({
        id: takeId(st.counters, 'feature'),
        key: 'x',
        name: 'X',
        createdRound: 0,
        expiresAfterRound: null,
        data: {},
      });
    });
    let died = 0;
    for (let i = 0; i < 20 && died === 0; i++) {
      const r = run(w, { a: [m('suicide_mission', w.M.h!)].map((a) => ({ ...a, params: { feature: s.cities['north' as CityId]!.specials.at(-1)!.id } })) }, s, `n-${i}`);
      if (r.state.minions[w.M.h!]) continue;
      died += 1;
      const ghouls = Object.values(r.state.minions);
      expect(ghouls).toHaveLength(1);
      expect(ghouls[0]).toMatchObject({ type: 'ghoul', level: 1, location: 'east', owner: { kind: 'player', id: w.P.a! } });
      expect(events(r, 'necromancers_ghoul')[0]!.audience).toEqual({ kind: 'players', ids: [w.P.a!] });
    }
    expect(died).toBe(1);
  });
});

describe('stealth, intercept och hunt rolls', () => {
  it('Always listening (Nosferatu): +1 intercept efter In the shadows, staplas inte', () => {
    const w = world({ a: { clan: 'nosferatu', title: null }, b: { title: null } });
    const r = run(w, { a: [v('in_the_shadows'), v('watchful_eyes'), v('hide')] });
    const during = { ...cloneJson(r.state), round: 1 } as GameState;
    // Watchful Eyes +1, Always listening +1 (en gång trots både In the shadows och Hide).
    expect(playerStat(during, content, w.P.a!, 'intercept')).toBe(2);
    const r2 = run(w, { b: [v('in_the_shadows')] });
    expect(playerStat({ ...cloneJson(r2.state), round: 1 } as GameState, content, w.P.b!, 'intercept')).toBe(0);
  });

  it('Seduction (Ministry): en Eye ser inte en aktion den annars hade sett', () => {
    const seen = (clan: 'ministry' | 'brujah') => {
      const w = world({ a: { clan, title: null }, o: { title: null, location: 'east' } }, { eye: { owner: 'o', type: 'eye', level: 1, location: 'north' } });
      const r = run(w, { a: [v('in_the_shadows'), v('bleed')] });
      return events(r, 'action_observed').filter(
        (ev) => ev.data!.actionId === 'bleed' && ev.audience.kind === 'players' && ev.audience.ids.includes(w.P.o!),
      ).length;
    };
    expect(seen('brujah')).toBe(1);
    expect(seen('ministry')).toBe(0);
  });

  it('Apex predators och Seduction i hunt rolls; Master thieves på Steal an artifact', () => {
    const w = world({ g: { clan: 'gangrel' }, x: { clan: 'ministry' }, y: {} }, { eye: { owner: 'y', type: 'eye' } });
    const P = (k: string) => ({ kind: 'player' as const, id: w.P[k]! });
    const eye = { kind: 'minion' as const, id: w.M.eye! as string };
    expect(clanHuntModifier(w.state, content, P('g'), P('y'))).toBe(1);
    expect(clanHuntModifier(w.state, content, P('y'), P('g'))).toBe(0);
    expect(clanHuntModifier(w.state, content, eye, P('x'))).toBe(-1);
    expect(clanHuntModifier(w.state, content, eye, P('g'))).toBe(0);
    const ravnos = { ...w.state.players[w.P.g!]!, clan: 'ravnos' as const };
    expect(clanStealthBonus(content, ravnos, 'steal_an_artifact', 'vampire')).toBe(1);
    expect(clanStealthBonus(content, ravnos, 'bleed', 'vampire')).toBe(0);
  });
});

describe('listan: kostnad, Trifle och budget', () => {
  const analyze = (state: GameState, pid: PlayerId, actions: SubmittedAction[]) =>
    analyzeDraft(buildPlayerView(state, content, pid), content, { actions, royalPrivilegesToSpend: 0 }, {});

  it('Socialites (Toreador): faction actions 5 billigare, inte Give', () => {
    const w = world({ t: { clan: 'toreador' }, b: {} });
    const a = analyze(w.state, w.P.t!, [
      v('sabotage', { city: 'east', stat: 'stability' }),
      v('give', { recipient: w.P.b!, blood: 30, minions: [], artifacts: [] }),
    ]);
    expect(a.entries.map((e) => e.cost)).toEqual([15, 30]);
    expect(analyze(w.state, w.P.b!, [v('sabotage', { city: 'east', stat: 'stability' })]).entries[0]!.cost).toBe(20);
  });

  it('Hated by kindred (Salubri): bara en Give per rond', () => {
    const w = world({ s: { clan: 'salubri' }, b: {} });
    const give = v('give', { recipient: w.P.b!, blood: 10, minions: [], artifacts: [] });
    expect(analyze(w.state, w.P.s!, [give]).ok).toBe(true);
    const a = analyze(w.state, w.P.s!, [give, give]);
    expect(a.errors.map((e) => [e.code, e.entryIndex])).toEqual([['max_per_round', 1]]);
  });

  it('Over ambitious (Lasombra): ingen Trifle med mindre blood än efter förra rondens betalning', () => {
    const w = world({ l: { clan: 'lasombra', title: 'prince' } });
    const list = [v('watchful_eyes'), v('in_the_shadows'), v('bleed'), v('blood_for_blood')];
    const withBefore = (n: number | null) => mutate(w, (s) => (s.players[w.P.l!]!.bloodAfterPayingLastRound = n));
    // Thaumaturgy har Trifle.
    const thaum = (s: GameState) =>
      mutate({ ...w, state: s }, (st) => (st.players[w.P.l!]!.disciplines = { thaumaturgy: 'basic' }));
    const tList = [v('thaumaturgy', { target: w.P.l!, discipline: 'potence' }), ...list.slice(0, 3)];
    expect(analyze(thaum(withBefore(null)), w.P.l!, tList).ap.used).toBe(3);
    expect(analyze(thaum(withBefore(100)), w.P.l!, tList).ap.used).toBe(3);
    expect(analyze(thaum(withBefore(101)), w.P.l!, tList).ap.used).toBe(4);
  });

  it('Over ambitious: fas 1a sparar blood efter betalningen', () => {
    const w = world({ l: { clan: 'lasombra', title: null } });
    const r = run(w, { l: [v('move', { to: 'east' })] });
    expect(r.state.players[w.P.l!]!.bloodAfterPayingLastRound).toBe(90);
  });

  it('Blood mage (Tremere): rondens enda Thaumaturgy kostar ingen action och sparar Trifle', () => {
    const w = world({ t: { clan: 'tremere', title: 'prince' } });
    const s = mutate(w, (st) => (st.players[w.P.t!]!.disciplines = { thaumaturgy: 'mastered' }));
    const th = v('thaumaturgy', { target: w.P.t!, discipline: 'potence' });
    const one = analyze(s, w.P.t!, [th, v('watchful_eyes'), v('in_the_shadows'), v('bleed')]);
    expect(one.entries[0]).toMatchObject({ clanFree: true, trifleFree: false, ap: 0 });
    expect(one.ap.used).toBe(3);
    // Två Thaumaturgy: ingen är gratis via Blood mage, den första via Trifle.
    const two = analyze(s, w.P.t!, [th, { ...th, params: { target: w.P.t!, discipline: 'animalism' } }]);
    expect(two.entries.map((e) => [e.clanFree, e.trifleFree])).toEqual([
      [false, true],
      [false, false],
    ]);
  });

  it('Masters of shadows (Lasombra): valet finns på första Oblivion och gör entryn Undetectable', () => {
    const w = world({ l: { clan: 'lasombra', title: null }, o: { title: null } });
    const s = mutate(w, (st) => {
      st.players[w.P.l!]!.disciplines = { oblivion: 'basic' };
      st.players[w.P.l!]!.blood = 200;
    });
    const view = buildPlayerView(s, content, w.P.l!);
    const list = [keyed(v('oblivion', { target: w.P.o! }), 'k0'), keyed(v('bleed'), 'k1'), keyed(m('minion_move', 'x'), 'k2')];
    const req = nextParam(view, content, list, 0);
    expect(req?.key).toBe(MASTERS_OF_SHADOWS_PARAM);
    expect(req?.options?.map((o) => o.value)).toEqual(['k1']);
    // Inte för en annan klan.
    const brujah = mutate({ ...w, state: s }, (st) => (st.players[w.P.l!]!.clan = 'brujah'));
    expect(nextParam(buildPlayerView(brujah, content, w.P.l!), content, list, 0)).toBeNull();

    const chosen = [keyed(v('oblivion', { target: w.P.o!, [MASTERS_OF_SHADOWS_PARAM]: 'k1' }), 'k0'), keyed(v('bleed'), 'k1')];
    expect(analyze(s, w.P.l!, chosen).entries.map((e) => e.stealth)).toEqual([1, 'undetectable']);

    // Vid upplösningen observeras Bleed inte av vampyren i samma stad.
    const observedBleed = (actions: SubmittedAction[]) =>
      events(run(w, { l: actions }, s), 'action_observed').filter((ev) => ev.data!.actionId === 'bleed').length;
    expect(observedBleed([keyed(v('oblivion', { target: w.P.o! }), 'k0'), keyed(v('bleed'), 'k1')])).toBeGreaterThan(0);
    expect(observedBleed(chosen)).toBe(0);
  });
});

describe('createGameState', () => {
  it('ger en Toreador en obsession bland kampanjens artefakter', () => {
    const input = { ...SAMPLE_INPUT, players: SAMPLE_INPUT.players.map((p, i) => (i === 0 ? { ...p, clan: 'toreador' as const } : p)) };
    const state = createGameState(input, content);
    const toreador = Object.values(state.players).find((p) => p.clan === 'toreador')!;
    expect(toreador.obsession?.kind).toBe('artifact');
    const a = state.artifacts[toreador.obsession!.id]!;
    expect(a.holder).not.toEqual({ kind: 'player', id: toreador.id });
    // Andra klaner får ingen.
    expect(Object.values(state.players).filter((p) => p.obsession !== null)).toHaveLength(1);
  });
});
