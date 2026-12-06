/**
 * GM:s uppsättning av en kampanj före start (Trello "GM kampanj set up", K15–K20).
 *
 * Uppsättningen är ett utkast som GM ändrar fritt i lobbyn: kartan (städer som
 * noder, grannar, sekt, problems och specials), startstad och startartefakter per
 * spelare. Allt som kan slumpas slumpas av funktionerna här med en seed, så att
 * GM ser resultatet och kan ändra det innan kampanjen startar. Själva starten går
 * genom `buildCampaignInput`.
 */
import { ARTIFACT_KEYS, type ArtifactKey } from '../content/artifacts.js';
import { STARTING_FEATURE_LIBRARY, type StartingFeatureLibrary } from '../content/cityFeatures.js';
import type { Content } from '../content/index.js';
import type { MapTemplate, StartingFeature } from '../content/maps/types.js';
import { createRng, deriveSeed } from '../rng.js';
import { createGameState, validateMapTemplate } from '../state/create.js';
import { DISGUISE_TITLES, type Faction, type Title } from '../state/enums.js';
import { deriveCharacter } from './build.js';
import type { CampaignLobby, TitleAssignment } from './lobby.js';
import { buildCampaignInput } from './setup.js';
import type { CreationIssue, CreationResult } from './types.js';

export interface CampaignSetupConfig {
  /** Kampanjens karta, en kopia som GM ändrar (K16, K17). */
  readonly map: MapTemplate;
  /** Startstad (stadsnyckel) per användare. */
  readonly placements: Readonly<Record<string, string>>;
  /** GM:s startartefakter per användare (K15). Saknas = dras vid start. */
  readonly artifacts: Readonly<Record<string, readonly ArtifactKey[]>>;
}

export function createSetupConfig(map: MapTemplate): CampaignSetupConfig {
  return { map, placements: {}, artifacts: {} };
}

/** En tom karta att bygga från grunden. */
export const BLANK_MAP: MapTemplate = {
  key: 'custom',
  name: 'Custom map',
  provisional: false,
  seaRegions: [],
  cities: [],
  adjacencies: [],
};

// ---------------------------------------------------------------------------
// Titlar (K19)

/** Titlar som kan slumpas i V1, i utdelningsordning. */
const RANDOM_TITLES: readonly Title[] = ['inner_circle', 'prince', 'baron', 'archbishop'];

/**
 * Förslag på titelfördelning för `players` spelare (provisoriskt, BACKLOG):
 * 2 Inner Circle, resten jämnt på Prince, Baron och Archbishop (rest till Prince, sedan Baron).
 */
export function defaultTitleCounts(players: number): Partial<Record<Title, number>> {
  const ic = Math.min(2, Math.max(0, players));
  const rest = Math.max(0, players - ic);
  const base = Math.floor(rest / 3);
  const extra = rest % 3;
  return { inner_circle: ic, prince: base + (extra > 0 ? 1 : 0), baron: base + (extra > 1 ? 1 : 0), archbishop: base };
}

/**
 * Slumpar titlar mellan användarna. Summan av `counts` måste vara exakt antalet
 * användare. En Archbishop får en slumpad förklädnad (Prince eller Baron).
 */
export function randomizeTitles(
  userIds: readonly string[],
  counts: Readonly<Partial<Record<Title, number>>>,
  seed: string,
  allowedTitles: readonly Title[],
): CreationResult<Record<string, TitleAssignment>> {
  const issues: CreationIssue[] = [];
  const pool: Title[] = [];
  for (const [title, n] of Object.entries(counts) as [Title, number][]) {
    if (!Number.isInteger(n) || n < 0) issues.push({ path: `counts.${title}`, message: `${title}: the count must be 0 or more` });
    else if (n > 0 && !allowedTitles.includes(title)) issues.push({ path: `counts.${title}`, message: `the title ${title} is not used in the campaign` });
  }
  for (const t of RANDOM_TITLES) for (let i = 0; i < (counts[t] ?? 0); i++) pool.push(t);
  const extra = (Object.keys(counts) as Title[]).filter((t) => !RANDOM_TITLES.includes(t) && (counts[t] ?? 0) > 0);
  for (const t of extra) for (let i = 0; i < (counts[t] ?? 0); i++) pool.push(t);
  if (issues.length === 0 && pool.length !== userIds.length) {
    issues.push({ path: 'counts', message: `${pool.length} titles for ${userIds.length} players: the counts must add up to the number of players` });
  }
  if (issues.length > 0) return { ok: false, issues };

  const rng = createRng(deriveSeed(seed, 'setup', 'titles'));
  const users = rng.shuffle([...userIds].sort());
  const result: Record<string, TitleAssignment> = {};
  users.forEach((userId, i) => {
    const title = pool[i] as Title;
    result[userId] = { title, disguise: title === 'archbishop' ? rng.pick(DISGUISE_TITLES) : null };
  });
  return { ok: true, value: result };
}

// ---------------------------------------------------------------------------
// Startstäder (K20)

/**
 * Slumpar startstad för lobbyns platser. Stadstitlar får olika städer och
 * föredrar en stad med samma (skenbara) sekt, sedan en stad utan sekt.
 * Inner Circle föredrar Camarilla-städer; flera spelare utan stad får dela stad.
 */
export function randomizePlacements(
  lobby: CampaignLobby,
  map: MapTemplate,
  seed: string,
  content: Content,
): CreationResult<Record<string, string>> {
  if (map.cities.length === 0) return { ok: false, issues: [{ path: 'map', message: 'the map has no cities' }] };
  const rng = createRng(deriveSeed(seed, 'setup', 'placements'));
  const taken = new Set<string>();
  const result: Record<string, string> = {};
  const issues: CreationIssue[] = [];
  const sectOf = new Map(map.cities.map((c) => [c.key, c.sect ?? null]));
  const keys = map.cities.map((c) => c.key);

  const choose = (candidates: readonly string[], sect: Faction | null): string | undefined => {
    const same = candidates.filter((k) => sect !== null && sectOf.get(k) === sect);
    const none = candidates.filter((k) => sectOf.get(k) === null);
    const pool = same.length > 0 ? same : none.length > 0 ? none : candidates;
    return pool.length > 0 ? rng.pick(pool) : undefined;
  };

  // Stadstitlarna först, så att de får egna städer.
  const derived = lobby.seats.map((seat) => ({ seat, c: deriveCharacter(seat.build, content, { allowedTitles: lobby.config.allowedTitles }) }));
  const ordered = [...derived.filter((d) => d.c.ok && d.c.value.startsWithCity), ...derived.filter((d) => !d.c.ok || !d.c.value.startsWithCity)];
  for (const { seat, c } of ordered) {
    if (!c.ok) {
      issues.push({ path: `placements.${seat.userId}`, message: `${seat.build.name}: invalid character` });
      continue;
    }
    const v = c.value;
    if (v.startsWithCity) {
      const key = choose(keys.filter((k) => !taken.has(k)), v.disguise?.faction ?? v.faction);
      if (key === undefined) {
        issues.push({ path: `placements.${seat.userId}`, message: 'the map has fewer cities than players with a city title' });
        continue;
      }
      taken.add(key);
      result[seat.userId] = key;
    } else {
      const free = keys.filter((k) => !taken.has(k));
      result[seat.userId] = choose(free.length > 0 ? free : keys, v.title === 'inner_circle' ? 'camarilla' : null) as string;
    }
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: result };
}

// ---------------------------------------------------------------------------
// Startartefakter (K15)

/**
 * Drar startartefakter per plats: lika många som karaktären ska ha (titelns plus
 * My treasure), ur artefakterna med `inRandomPool`, utan dubbletter.
 */
export function randomizeArtifacts(
  lobby: CampaignLobby,
  seed: string,
  content: Content,
): CreationResult<Record<string, ArtifactKey[]>> {
  const deck = createRng(deriveSeed(seed, 'setup', 'artifacts')).shuffle(ARTIFACT_KEYS.filter((k) => content.artifacts[k].inRandomPool));
  const result: Record<string, ArtifactKey[]> = {};
  const issues: CreationIssue[] = [];
  for (const seat of lobby.seats) {
    const c = deriveCharacter(seat.build, content, { allowedTitles: lobby.config.allowedTitles });
    const n = c.ok ? c.value.randomArtifacts : 0;
    const keys = deck.splice(0, n);
    if (keys.length < n) issues.push({ path: `artifacts.${seat.userId}`, message: 'the artifact pool is not large enough for all starting artifacts' });
    result[seat.userId] = keys;
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: result };
}

/** Hur många startartefakter karaktären ska ha enligt titeln och My treasure. */
export function expectedArtifactCount(lobby: CampaignLobby, userId: string, content: Content): number | null {
  const seat = lobby.seats.find((s) => s.userId === userId);
  if (!seat) return null;
  const c = deriveCharacter(seat.build, content, { allowedTitles: lobby.config.allowedTitles });
  return c.ok ? c.value.randomArtifacts : null;
}

// ---------------------------------------------------------------------------
// Problems och specials (K17)

/** Chans per stad vid slumpning (provisoriskt, BACKLOG). */
export const RANDOM_PROBLEM_CHANCE = 0.5;
export const RANDOM_SPECIAL_CHANCE = 0.25;

/**
 * Slumpar om alla städers problems och specials: varje stad får ett problem med
 * 50 % och en special med 25 %, ur biblioteket. GM kan ändra resultatet.
 */
export function randomizeCityFeatures(
  map: MapTemplate,
  seed: string,
  library: StartingFeatureLibrary = STARTING_FEATURE_LIBRARY,
): MapTemplate {
  const rng = createRng(deriveSeed(seed, 'setup', 'features'));
  const draw = (list: readonly StartingFeature[], chance: number): StartingFeature[] =>
    list.length > 0 && rng.chance(chance) ? [{ ...rng.pick(list) }] : [];
  return {
    ...map,
    cities: map.cities.map((c) => ({
      ...c,
      problems: draw(library.problems, RANDOM_PROBLEM_CHANCE),
      specials: draw(library.specials, RANDOM_SPECIAL_CHANCE),
    })),
  };
}

// ---------------------------------------------------------------------------
// Kontroll före start

/**
 * Provkör starten: samma kontroller som `gm_start_campaign` gör, utan att
 * slumpa något som syns. Tom lista = kampanjen kan starta.
 */
export function checkCampaignSetup(lobby: CampaignLobby, setup: CampaignSetupConfig, content: Content): CreationIssue[] {
  const issues: CreationIssue[] = validateMapTemplate(setup.map).map((message) => ({ path: 'map', message }));
  const max = content.rules.cityStatMax;
  for (const c of setup.map.cities) {
    for (const stat of ['stability', 'masquerade', 'intercept'] as const) {
      const v = c[stat];
      if (!Number.isInteger(v) || v < 0 || v > max) issues.push({ path: `map.${c.key}.${stat}`, message: `${c.name}: ${stat} must be 0–${max}` });
    }
    if (!Number.isInteger(c.bloodFlow) || c.bloodFlow < 0) issues.push({ path: `map.${c.key}.bloodFlow`, message: `${c.name}: blood flow must be 0 or more` });
  }
  if (setup.map.cities.length === 0) issues.push({ path: 'map', message: 'the map has no cities' });
  if (issues.length > 0) return issues;

  const placements = Object.fromEntries(
    lobby.seats.flatMap((s) => (setup.placements[s.userId] !== undefined ? [[s.userId, { location: setup.placements[s.userId] as string }]] : [])),
  );
  const built = buildCampaignInput(
    { lobby, seed: 'check', map: setup.map, placements, artifacts: pickSeated(lobby, setup.artifacts) },
    content,
  );
  if (!built.ok) return [...built.issues];
  try {
    createGameState(built.value.input, content);
  } catch (e) {
    return [{ path: 'campaign', message: (e as Error).message }];
  }
  return [];
}

/** GM:s artefaktval för spelare som fortfarande sitter i lobbyn. */
export function pickSeated<T>(lobby: CampaignLobby, byUser: Readonly<Record<string, T>>): Record<string, T> {
  const seated = new Set(lobby.seats.map((s) => s.userId));
  return Object.fromEntries(Object.entries(byUser).filter(([u]) => seated.has(u)));
}

/** Gör en stadsnyckel av ett namn: `Kings Landing` -> `kings_landing`, unik mot `taken`. */
export function cityKeyFromName(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!/^[a-z]/.test(base)) base = `city_${base}`.replace(/_+$/, '');
  let key = base;
  for (let n = 2; used.has(key); n++) key = `${base}_${n}`;
  return key;
}
