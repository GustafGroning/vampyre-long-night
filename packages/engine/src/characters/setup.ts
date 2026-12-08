/**
 * Från lobby till kampanjstart: gör om platserna till `CreateGameInput` för
 * `createGameState` (K13, K14).
 *
 * GM placerar varje karaktär i en stad. För stadstitlar (Prince, Baron,
 * förklädd Archbishop) blir staden också deras startstad. Startartefakter (titelns
 * plus My treasure) dras seedat ur kampanjens artefaktpool; resten av poolen
 * ligger kvar för senare dragningar. Ring of Tremere är avstängd (K14).
 *
 * GM:s uppsättning (K15–K19): GM kan välja startartefakterna per spelare i
 * stället för dragningen, en stadstitels startstad får innehavarens skenbara
 * sekt, och en Inner Circle-spelares startstad får alltid Inner Circle Stronghold.
 */
import { ARTIFACT_KEYS, requiresBoundDiscipline, type ArtifactKey } from '../content/artifacts.js';
import { INNER_CIRCLE_STRONGHOLD } from '../content/cityFeatures.js';
import type { Content } from '../content/index.js';
import type { CityTemplate, MapTemplate } from '../content/maps/types.js';
import type { Faction } from '../state/enums.js';
import { createRng, deriveSeed } from '../rng.js';
import type { ArtifactSetup, CreateGameInput, PlayerSetup } from '../state/create.js';
import { formatId, type PlayerId } from '../state/ids.js';
import { deriveCharacter } from './build.js';
import type { CampaignLobby } from './lobby.js';
import type { CreationIssue, CreationResult } from './types.js';

export interface SeatPlacement {
  /** Stadsnyckel. För stadstitlar även startstaden. */
  readonly location: string;
}

export interface CampaignSetupInput {
  readonly lobby: CampaignLobby;
  readonly seed: string;
  readonly map: MapTemplate;
  /** GM:s placering per användare. */
  readonly placements: Readonly<Record<string, SeatPlacement>>;
  readonly npcs?: readonly { readonly name: string }[];
  /**
   * Artefakter som finns i kampanjen. Standard: alla med `inRandomPool`, en av
   * varje. Startartefakter dras härifrån; resten blir `artifactPool`.
   */
  readonly artifactKeys?: readonly ArtifactKey[];
  /**
   * GM:s startartefakter per användare (K15). Listan ersätter dragningen för den
   * spelaren, oavsett antal. Saknas = titelns och My treasures antal dras.
   */
  readonly artifacts?: Readonly<Record<string, readonly ArtifactKey[]>>;
  readonly maxRounds?: number;
}

export interface CampaignSetup {
  readonly input: CreateGameInput;
  /** Vilket `PlayerId` varje användare får i state. */
  readonly playerIds: Readonly<Record<string, PlayerId>>;
}

export function buildCampaignInput(setup: CampaignSetupInput, content: Content): CreationResult<CampaignSetup> {
  const issues: CreationIssue[] = [];
  const add = (path: string, message: string): void => {
    issues.push({ path, message });
  };
  const { lobby } = setup;
  if (lobby.seats.length === 0) add('lobby', 'the campaign has no players');

  const cityKeys = new Set(setup.map.cities.map((c) => c.key));
  const homeCities = new Map<string, string>();
  /** Startstädernas sekt (stadstitlar) och Inner Circle-städerna (K16, K18). */
  const homeSects = new Map<string, Faction>();
  const strongholds = new Set<string>();

  // GM:s egna val (K15): kända, inte Ring of Tremere, och varje artefakt bara en gång.
  const chosen = new Set<ArtifactKey>();
  for (const [userId, keys] of Object.entries(setup.artifacts ?? {})) {
    for (const key of keys) {
      if (!(ARTIFACT_KEYS as readonly string[]).includes(key)) add(`artifacts.${userId}`, `unknown artifact ${String(key)}`);
      else if (requiresBoundDiscipline(key)) add(`artifacts.${userId}`, `${content.artifacts[key].name} cannot be given yet: choosing the discipline has no flow`);
      else if (chosen.has(key)) add(`artifacts.${userId}`, `${content.artifacts[key].name} is given to more than one player`);
      chosen.add(key);
    }
  }

  const deck = createRng(deriveSeed(setup.seed, 'creation', 'artifacts')).shuffle(
    (setup.artifactKeys ?? ARTIFACT_KEYS.filter((k) => content.artifacts[k].inRandomPool)).filter((k) => !chosen.has(k)),
  );
  // Artefakter som kräver ett val när man får dem (Ring of Tremere) kan inte dras än (K14).
  for (const key of setup.artifactKeys ?? []) {
    if (requiresBoundDiscipline(key)) add('artifactKeys', `${key} cannot be in the pool yet: choosing the discipline has no flow`);
  }

  const players: PlayerSetup[] = [];
  const playerIds: Record<string, PlayerId> = {};

  lobby.seats.forEach((seat, i) => {
    const path = `seats[${i}]`;
    const derived = deriveCharacter(seat.build, content, { allowedTitles: lobby.config.allowedTitles });
    if (!derived.ok) {
      for (const issue of derived.issues) add(`${path}.${issue.path}`, issue.message);
      return;
    }
    const c = derived.value;

    const placement = setup.placements[seat.userId];
    if (placement === undefined) {
      add(`${path}.placement`, `${c.name} has no starting location`);
      return;
    }
    if (!cityKeys.has(placement.location)) {
      add(`${path}.placement`, `unknown city "${placement.location}"`);
      return;
    }
    if (c.startsWithCity) {
      const other = homeCities.get(placement.location);
      if (other !== undefined) add(`${path}.placement`, `${placement.location} is already the starting city of ${other}`);
      homeCities.set(placement.location, c.name);
      homeSects.set(placement.location, c.disguise?.faction ?? c.faction);
    }
    if (c.title === 'inner_circle') strongholds.add(placement.location);

    const artifacts: ArtifactSetup[] = [];
    const own = setup.artifacts?.[seat.userId];
    if (own !== undefined) artifacts.push(...own.map((definition) => ({ definition })));
    for (let n = 0; own === undefined && n < c.randomArtifacts; n++) {
      const key = deck.shift();
      if (key === undefined) {
        add(`${path}.artifacts`, 'the artifact pool is not large enough for all starting artifacts');
        break;
      }
      artifacts.push({ definition: key });
    }

    players.push({
      name: c.name,
      clan: c.clan,
      faction: c.faction,
      title: c.title,
      ...(c.disguise !== null ? { disguise: c.disguise } : {}),
      location: placement.location,
      ...(c.startsWithCity ? { controls: [placement.location] } : {}),
      blood: c.blood,
      disciplines: c.disciplines,
      statBonuses: c.statBonuses,
      expSpent: c.expSpent,
      minions: c.minions,
      artifacts,
      royalPrivileges: c.royalPrivileges,
      startingVp: c.startingVp,
      startingCityUpgrades: c.startingCityUpgrades,
    });
    playerIds[seat.userId] = formatId('player', players.length);
  });

  if (issues.length > 0) return { ok: false, issues };

  return {
    ok: true,
    value: {
      input: {
        campaignId: lobby.campaignId,
        seed: setup.seed,
        map: withStartingCities(setup.map, homeSects, strongholds),
        players,
        artifactPool: deck.map((definition) => ({ definition })),
        ...(setup.npcs !== undefined ? { npcs: setup.npcs } : {}),
        ...(setup.maxRounds !== undefined ? { maxRounds: setup.maxRounds } : {}),
      },
      playerIds,
    },
  };
}

/**
 * Kartan som kampanjen startar med: stadstitlarnas startstäder får innehavarens
 * skenbara sekt (K16) och Inner Circle-städerna sin Stronghold (K18).
 */
function withStartingCities(map: MapTemplate, homeSects: ReadonlyMap<string, Faction>, strongholds: ReadonlySet<string>): MapTemplate {
  if (homeSects.size === 0 && strongholds.size === 0) return map;
  return {
    ...map,
    cities: map.cities.map((c): CityTemplate => {
      const sect = homeSects.get(c.key);
      const specials = c.specials ?? [];
      const addStronghold = strongholds.has(c.key) && !specials.some((f) => f.key === INNER_CIRCLE_STRONGHOLD.key);
      return {
        ...c,
        ...(sect !== undefined ? { sect } : {}),
        ...(addStronghold ? { specials: [...specials, INNER_CIRCLE_STRONGHOLD] } : {}),
      };
    }),
  };
}
