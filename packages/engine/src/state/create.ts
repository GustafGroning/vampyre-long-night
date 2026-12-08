/**
 * Skapar ett GameState för en ny kampanj från en kartmall och färdiga
 * karaktärer. Själva karaktärsskapandet (titelpaket, EXP, val av uppgraderingar,
 * SPEC B7) är ett eget flöde; här tas resultatet emot och valideras.
 */
import type { Content } from '../content/index.js';
import type { ArtifactKey } from '../content/artifacts.js';
import type { MapTemplate, StartingFeature } from '../content/maps/types.js';
import { STARTING_CITY_SPECIALS } from '../content/titles.js';
import { FACTIONS, type Clan, type Discipline, type DisciplineLevel, type Faction, type MinionLevel, type MinionType, type Stat, type Title } from './enums.js';
import {
  cityId as toCityId,
  emptyIdCounters,
  seaRegionId as toSeaRegionId,
  takeId,
  type ArtifactId,
  type IdCounters,
  type CityId,
  type NpcId,
  type PlayerId,
  type SeaRegionId,
} from './ids.js';
import { compareIds } from './json.js';
import { clanHasTrait } from '../content/clans.js';
import { createRng, deriveSeed, type Rng } from '../rng.js';
import type {
  Artifact,
  ArtifactHolder,
  City,
  Disguise,
  GameState,
  Minion,
  Mutable,
  Npc,
  Player,
  SeaRegion,
  StatModifier,
  VpEntry,
} from './types.js';
import { STATE_SCHEMA_VERSION } from './types.js';
import { assertValidState } from './validate.js';

// ---------------------------------------------------------------------------
// Karta
// ---------------------------------------------------------------------------

const CITY_KEY = /^[a-z][a-z0-9_]*$/;

/** Kontrollerar en kartmall. Returnerar alla fel. */
export function validateMapTemplate(map: MapTemplate): string[] {
  const errors: string[] = [];
  const keys = new Set<string>();
  const seas = new Set(map.seaRegions.map((r) => r.key));
  if (seas.size !== map.seaRegions.length) errors.push('duplicate sea regions');
  for (const c of map.cities) {
    if (!CITY_KEY.test(c.key)) errors.push(`invalid city key "${c.key}"`);
    if (keys.has(c.key)) errors.push(`duplicate city ${c.key}`);
    keys.add(c.key);
    if (c.isPort !== c.seaRegions.length > 0) errors.push(`${c.key}: port ⇔ at least one sea region`);
    for (const r of c.seaRegions) if (!seas.has(r)) errors.push(`${c.key}: unknown sea region ${r}`);
    if (c.sect !== undefined && !FACTIONS.includes(c.sect)) errors.push(`${c.key}: unknown sect ${String(c.sect)}`);
    const featureKeys = new Set<string>();
    for (const f of [...(c.problems ?? []), ...(c.specials ?? [])]) {
      if (!CITY_KEY.test(f.key)) errors.push(`${c.key}: invalid problem/special key "${f.key}"`);
      if (!f.name.trim()) errors.push(`${c.key}: a problem/special has no name`);
      if (featureKeys.has(f.key)) errors.push(`${c.key}: ${f.key} occurs twice`);
      featureKeys.add(f.key);
    }
  }
  const pairs = new Set<string>();
  for (const [a, b] of map.adjacencies) {
    if (!keys.has(a) || !keys.has(b)) errors.push(`adjacent pair ${a}–${b}: unknown city`);
    if (a === b) errors.push(`adjacent pair ${a}–${b}: same city`);
    const id = [a, b].sort().join('|');
    if (pairs.has(id)) errors.push(`adjacent pair ${a}–${b} occurs twice`);
    pairs.add(id);
  }
  return errors;
}

/** Instansierar en kartmall till städer och havsregioner för state. */
export function instantiateMap(
  map: MapTemplate,
  counters: IdCounters = emptyIdCounters(),
): {
  cities: Record<CityId, City>;
  seaRegions: Record<SeaRegionId, SeaRegion>;
} {
  const errors = validateMapTemplate(map);
  if (errors.length > 0) throw new Error(`Invalid map ${map.key}:\n  ${errors.join('\n  ')}`);

  const neighbours = new Map<string, Set<string>>(map.cities.map((c) => [c.key, new Set<string>()]));
  for (const [a, b] of map.adjacencies) {
    neighbours.get(a)?.add(b);
    neighbours.get(b)?.add(a);
  }

  const cities = {} as Record<CityId, City>;
  for (const t of [...map.cities].sort((x, y) => compareIds(x.key, y.key))) {
    const id = toCityId(t.key);
    cities[id] = {
      id,
      name: t.name,
      adjacent: [...(neighbours.get(t.key) ?? [])].sort(compareIds).map(toCityId),
      isPort: t.isPort,
      seaRegions: [...t.seaRegions].sort(compareIds).map(toSeaRegionId),
      controllerId: null,
      contestants: [],
      stability: t.stability,
      masquerade: t.masquerade,
      intercept: t.intercept,
      bloodFlow: t.bloodFlow,
      modifiers: [],
      influence: 0,
      revoltCounters: 0,
      problems: [],
      specials: [],
      masqueradeViolation: null,
      ...(t.sect !== undefined ? { allegiance: t.sect } : {}),
      ...(t.position ? { position: { x: t.position.x, y: t.position.y } } : {}),
    };
  }
  // Startfeatures (K17) får id i stadsordning, problems före specials.
  for (const t of [...map.cities].sort((x, y) => compareIds(x.key, y.key))) {
    const c = cities[toCityId(t.key)] as unknown as Mutable<City>;
    const feature = (f: StartingFeature, kind: 'problem' | 'special') => ({
      id: takeId(counters, 'feature'),
      key: f.key,
      name: f.name,
      createdRound: 0,
      expiresAfterRound: null,
      data: { origin: 'campaign_setup', kind, text: f.text },
    });
    for (const f of t.problems ?? []) c.problems.push(feature(f, 'problem'));
    for (const f of t.specials ?? []) c.specials.push(feature(f, 'special'));
  }
  const seaRegions = {} as Record<SeaRegionId, SeaRegion>;
  for (const r of [...map.seaRegions].sort((x, y) => compareIds(x.key, y.key))) {
    const id = toSeaRegionId(r.key);
    seaRegions[id] = { id, name: r.name, storm: null };
  }
  return { cities, seaRegions };
}

// ---------------------------------------------------------------------------
// Spelare
// ---------------------------------------------------------------------------

export interface MinionSetup {
  readonly name: string;
  readonly type: MinionType;
  readonly level: MinionLevel;
  /** Stadsnyckel. Standard: spelarens startstad. */
  readonly city?: string;
}

export interface ArtifactSetup {
  readonly definition: ArtifactKey;
  readonly boundDiscipline?: Discipline;
}

/**
 * Startuppgradering som gäller vampyrens startstad (gd:719–740): permanent
 * blood flow, permanent intercept eller en special. Appliceras på första staden
 * i `controls`.
 */
export type StartingCityUpgrade =
  | { readonly kind: 'blood_flow'; readonly amount: number }
  | { readonly kind: 'intercept'; readonly amount: number }
  | { readonly kind: 'special'; readonly key: string };

export interface PlayerSetup {
  readonly name: string;
  readonly clan: Clan;
  readonly faction: Faction;
  readonly title: Title | null;
  /** Krävs för en dold Archbishop. */
  readonly disguise?: Disguise;
  /** Stadsnyckel där vampyren börjar. */
  readonly location: string;
  /** Städer vampyren kontrollerar vid start (stadstitlar). */
  readonly controls?: readonly string[];
  readonly blood: number;
  readonly disciplines: Readonly<Partial<Record<Discipline, DisciplineLevel>>>;
  /** Permanenta stat-bonusar från skapandet, per källa (t.ex. `exp:greater_strength`). */
  readonly statBonuses?: readonly { readonly stat: Stat; readonly amount: number; readonly source: string }[];
  readonly expSpent?: number;
  readonly minions?: readonly MinionSetup[];
  readonly artifacts?: readonly ArtifactSetup[];
  readonly royalPrivileges?: number;
  /** Start-VP (Inner Circle 3, gd:699). Bokförs i ledgern som `start`. */
  readonly startingVp?: number;
  /** Startuppgraderingar för startstaden. Kräver minst en stad i `controls`. */
  readonly startingCityUpgrades?: readonly StartingCityUpgrade[];
}

export interface CreateGameInput {
  readonly campaignId: string;
  readonly seed: string;
  readonly map: MapTemplate;
  readonly players: readonly PlayerSetup[];
  readonly npcs?: readonly { readonly name: string }[];
  /** Artefakter som inte delats ut: läggs i poolen för slumpdragning. */
  readonly artifactPool?: readonly ArtifactSetup[];
  readonly maxRounds?: number;
}

/**
 * Bygger kampanjens starttillstånd (round 0, phase `setup`). Kastar om indata är
 * ogiltiga eller om resultatet bryter mot någon invariant.
 *
 * Regler som tillämpas automatiskt:
 * - Banu Haqim-cursen ger en permanent −1 Strength (`clan:banu_haqim`, gd:752).
 * - Archons får startantal loyalty counters från content (gd:332).
 * - Id:n delas ut i indataordning: `player-1`, `minion-1` …
 */
export function createGameState(input: CreateGameInput, content: Content): GameState {
  const counters = emptyIdCounters();
  const { cities, seaRegions } = instantiateMap(input.map, counters);
  const players = {} as Record<PlayerId, Player>;
  const npcs = {} as Record<NpcId, Npc>;
  const minions = {} as Record<string, Minion>;
  const artifacts = {} as Record<ArtifactId, Artifact>;

  const city = (key: string, who: string): CityId => {
    const id = toCityId(key);
    if (!(id in cities)) throw new Error(`${who}: unknown city "${key}"`);
    return id;
  };

  const addArtifact = (a: ArtifactSetup, holder: ArtifactHolder): void => {
    const id = takeId(counters, 'artifact');
    artifacts[id] = { id, definition: a.definition, holder, boundDiscipline: a.boundDiscipline ?? null };
  };

  for (const n of input.npcs ?? []) {
    const id = takeId(counters, 'npc');
    npcs[id] = { id, name: n.name };
  }

  for (const s of input.players) {
    const id = takeId(counters, 'player');
    const who = `player ${s.name}`;
    const location = city(s.location, who);

    const modifiers: StatModifier[] = (s.statBonuses ?? []).map((b) => ({
      stat: b.stat,
      amount: b.amount,
      source: b.source,
      expiresAfterRound: null,
    }));
    if (s.clan === 'banu_haqim') {
      modifiers.push({ stat: 'strength', amount: -1, source: 'clan:banu_haqim', expiresAfterRound: null });
    }

    const vpLedger: VpEntry[] = s.startingVp ? [{ round: 0, amount: s.startingVp, rule: 'start' }] : [];

    players[id] = {
      id,
      name: s.name,
      clan: s.clan,
      faction: s.faction,
      title: s.title,
      disguise: s.disguise ?? null,
      status: 'active',
      torpor: null,
      location,
      blood: s.blood,
      bloodAfterPayingLastRound: null,
      exp: { unspent: 0, spentTotal: s.expSpent ?? 0 },
      modifiers,
      disciplines: { ...s.disciplines },
      temporaryDisciplines: [],
      grantedArtifactActions: [],
      royalPrivileges: s.royalPrivileges ?? 0,
      bloodHunt: null,
      vpLedger,
      scoredCities: [],
      hasCommittedDiablerie: false,
      obsession: null,
      actionBudgetModifiers: [],
    };

    for (const key of s.controls ?? []) {
      const cid = city(key, who);
      const c = cities[cid] as unknown as Mutable<City>;
      if (c.controllerId !== null) throw new Error(`${who}: ${key} is already controlled by ${c.controllerId}`);
      c.controllerId = id;
    }

    const upgrades = s.startingCityUpgrades ?? [];
    if (upgrades.length > 0) {
      const home = s.controls?.[0];
      if (home === undefined) throw new Error(`${who}: city upgrades require a controlled city`);
      const c = cities[city(home, who)] as unknown as Mutable<City>;
      for (const u of upgrades) {
        if (u.kind === 'blood_flow') c.bloodFlow += u.amount;
        else if (u.kind === 'intercept') c.intercept += u.amount;
        else {
          const def = STARTING_CITY_SPECIALS[u.key];
          if (def === undefined) throw new Error(`${who}: unknown starting special "${u.key}"`);
          c.specials.push({
            id: takeId(counters, 'feature'),
            key: u.key,
            name: def.name,
            createdRound: 0,
            expiresAfterRound: null,
            data: { origin: 'starting_upgrade', ownerId: id, text: def.text },
          });
        }
      }
    }

    for (const m of s.minions ?? []) {
      const mid = takeId(counters, 'minion');
      minions[mid] = {
        id: mid,
        name: m.name,
        owner: { kind: 'player', id },
        type: m.type,
        level: m.level,
        location: m.city ? city(m.city, `${who}, minion ${m.name}`) : location,
        modifiers: [],
        loyaltyCounters: content.minionTypes[m.type].startingLoyalty,
        acquiredRound: 0,
        origin: { kind: 'standard' },
      };
    }

    for (const a of s.artifacts ?? []) addArtifact(a, { kind: 'player', id });
  }

  for (const a of input.artifactPool ?? []) addArtifact(a, { kind: 'pool' });

  // Obsession (Toreador-curse, CL5): en seedad artefakt i kampanjen, inte en egen.
  for (const pid of Object.keys(players).sort(compareIds) as PlayerId[]) {
    const p = players[pid]!;
    if (!clanHasTrait(content.clans, p.clan, 'obsession')) continue;
    (p as Mutable<Player>).obsession = drawObsession(artifacts, pid, createRng(deriveSeed(input.seed, 'obsession', pid)));
  }

  const state: GameState = {
    schemaVersion: STATE_SCHEMA_VERSION,
    campaignId: input.campaignId,
    seed: input.seed,
    round: 0,
    maxRounds: input.maxRounds ?? content.rules.maxRounds,
    phase: 'setup',
    counters,
    players,
    npcs,
    minions: minions as GameState['minions'],
    artifacts,
    cities,
    seaRegions,
    sabbat: { bases: {} },
    combats: {},
    missions: {},
    debates: {},
    effects: {},
    knowledge: { artifacts: {}, sabbatBases: {} },
    flags: { camarillaViolationGraceUsed: false, masqueradeCollapsed: false },
  };

  assertValidState(state, content);
  return state;
}

/**
 * Drar en obsession (CL5): helst en artefakt som någon annan redan har (spelare,
 * minion, NPC eller i en stad), annars en ur poolen. Aldrig en som spelaren själv
 * bär från start. `null` om kampanjen saknar sådana artefakter.
 */
export function drawObsession(
  artifacts: Readonly<Record<ArtifactId, Artifact>>,
  playerId: PlayerId,
  rng: Rng,
): Player['obsession'] {
  const candidates = (Object.keys(artifacts) as ArtifactId[])
    .sort(compareIds)
    .map((id) => artifacts[id]!)
    .filter((a) => !(a.holder.kind === 'player' && a.holder.id === playerId));
  const inPlay = candidates.filter((a) => a.holder.kind !== 'pool');
  const pool = inPlay.length > 0 ? inPlay : candidates;
  if (pool.length === 0) return null;
  return { kind: 'artifact', id: rng.pick(pool).id };
}
