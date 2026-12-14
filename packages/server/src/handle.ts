/**
 * Spelserverns logik: en operation in, ett svar ut. Ingen HTTP, ingen databas;
 * allt externt går via `ServerContext` (Store, Auth, klocka, slump).
 *
 * Regler som gäller alla operationer:
 * - Spelare får bara sin egen `PlayerView` (buildPlayerView) och sin egen lista.
 *   Seed, andras listor och GameState lämnar aldrig servern (B3, M9).
 * - Inlämning valideras av motorn mot aktuell state (B5) och sparas bara hel.
 */
import {
  BRITISH_ISLES_MAP,
  DEFAULT_CONTENT,
  DEMO_INPUT,
  TEST_MAP,
  addCharacter,
  assignTitle,
  buildCampaignInput,
  checkCampaignSetup,
  createLobby,
  pickSeated,
  randomizeTitles,
  FACTIONS,
  TITLES,
  ARTIFACT_KEYS,
  type ArtifactKey,
  type CampaignSetupConfig,
  type Faction,
  type StartingFeature,
  eligibleCharacters,
  joinCampaign,
  leaveCampaign,
  buildPlayerView,
  emptyBacklog,
  listCharacters,
  removeCharacter,
  updateCharacter,
  closeRound as closeWindow,
  createGameState,
  expectedPlayers,
  resolveRound,
  sortedIds,
  startGame,
  submitActions,
  type CampaignLobby,
  type CharacterBacklog,
  type CharacterBuild,
  type CharacterId,
  type Content,
  type CreateGameInput,
  type ExpPurchase,
  type MinionPick,
  type StartingUpgradeChoice,
  type CreationIssue,
  type DisguiseTitle,
  type GameState,
  type Json,
  type MapTemplate,
  type PlayerId,
  type RoundWindow,
  type SubmittedAction,
  type Submission,
  type Title,
} from '@vampyre/engine';
import type {
  ApiRequest,
  ApiResponses,
  CampaignMapKey,
  CampaignRole,
  CharacterSaveResponse,
  GmLobbyResponse,
  GmMapSource,
  LobbyResponse,
  SavedSubmission,
} from './api.js';
import type { AuthAdmin, LoadedGame, Membership, Store, StoredLobby } from './store.js';
import { gmHandlers } from './gm.js';
import { campaignHandlers, requireCampaignQuota } from './campaigns.js';
import { advanceRound, roundTimerHandlers } from './roundTimer.js';

import { ApiError } from './errors.js';
import { chatHandlers, syncCombatChats } from './chat.js';

export { ApiError };

export interface ServerContext {
  /** Inloggad användare (auth.users.id), eller null. */
  userId: string | null;
  store: Store;
  auth: AuthAdmin;
  /** Epoch ms. Motorn har ingen klocka (M10); servern äger tiden. */
  now: () => number;
  /** Ny slumpmässig seed för en rond (M9) och nya kampanj-id. */
  randomSeed: () => string;
  newId: () => string;
  content?: Content;
  /**
   * Ringklockan för chattar (C8): en innehållslös ping till användarnas privata
   * Realtime-kanal `inbox:<userId>`. Saknas = ingen ringning (tester, lokal server).
   */
  notify?: (userIds: string[], payload: { campaignId: string; channelId: string }) => Promise<void>;
}

/** Standard-deadline för en ny rond (P9). */
export const DEFAULT_DEADLINE_HOURS = 72;

export const bad = (message: string) => new ApiError(400, 'bad_request', message);
export const forbidden = (message: string) => new ApiError(403, 'forbidden', message);
export const notFound = (message: string) => new ApiError(404, 'not_found', message);
export const conflict = (message: string) => new ApiError(409, 'conflict', message);

// ---------------------------------------------------------------------------
// Indata

export function str(v: unknown, name: string): string {
  if (typeof v !== 'string' || v.length === 0) throw bad(`${name} is missing`);
  return v;
}

/** Röster: `{ optionId: antal }`. Motorn kontrollerar alternativ och antal; här bara formen. */
function parseVotes(v: unknown): Record<string, number> | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('votes must be an object');
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) out[k] = int(n, `votes.${k}`);
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Sabbat schemes: `{ playerId: antal }`. Motorn kontrollerar medlemmar och summa; här bara formen. */
function parseScheme(v: unknown): Record<string, number> | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('sabbatScheme must be an object');
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) out[k] = int(n, `sabbatScheme.${k}`);
  return out;
}

export function int(v: unknown, name: string, min = 0): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min) throw bad(`${name} must be an integer ≥ ${min}`);
  return v;
}

export function hours(v: unknown): number {
  if (v === undefined) return DEFAULT_DEADLINE_HOURS;
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 24 * 60) throw bad('deadlineHours must be 0–1440');
  return v;
}

export function isJson(v: unknown, depth = 0): v is Json {
  if (depth > 20) return false;
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every((x) => isJson(x, depth + 1));
  if (typeof v === 'object') return Object.values(v as object).every((x) => isJson(x, depth + 1));
  return false;
}

/** Plockar bara de fält motorn känner till, så att klienten inte kan smuggla in något. */
export function parseActions(v: unknown): SubmittedAction[] {
  if (!Array.isArray(v)) throw bad('actions must be a list');
  if (v.length > 50) throw bad('Too many actions');
  return v.map((raw, i) => {
    if (typeof raw !== 'object' || raw === null) throw bad(`actions[${i}] is not an object`);
    const a = raw as Record<string, unknown>;
    const actionId = str(a.actionId, `actions[${i}].actionId`);
    const p = a.performer as Record<string, unknown> | undefined;
    let performer: SubmittedAction['performer'];
    if (p?.kind === 'vampire') performer = { kind: 'vampire' };
    else if (p?.kind === 'minion') performer = { kind: 'minion', minionId: str(p.minionId, `actions[${i}].performer.minionId`) as never };
    else throw bad(`actions[${i}].performer is invalid`);
    const out: SubmittedAction = { actionId, performer };
    if (a.params !== undefined) {
      if (typeof a.params !== 'object' || a.params === null || Array.isArray(a.params) || !isJson(a.params)) {
        throw bad(`actions[${i}].params is invalid`);
      }
      out.params = a.params as { [key: string]: Json };
    }
    if (a.key !== undefined) out.key = str(a.key, `actions[${i}].key`);
    return out;
  });
}

export const obj = (v: unknown, name: string): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw bad(`${name} must be an object`);
  return v as Record<string, unknown>;
};

/** Text som får vara tom; motorn kontrollerar längd och innehåll. Taket skyddar bara lagringen. */
export function text(v: unknown, name: string, max = 5000): string {
  if (typeof v !== 'string') throw bad(`${name} must be text`);
  if (v.length > max) throw bad(`${name} is too long`);
  return v;
}

function num(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(`${name} must be a number`);
  return v;
}

function list(v: unknown, name: string, max: number): unknown[] {
  if (!Array.isArray(v)) throw bad(`${name} must be a list`);
  if (v.length > max) throw bad(`${name} has too many choices`);
  return v;
}

const UPGRADE_KINDS = ['extra_discipline', 'stat', 'minion', 'blood', 'city_blood_flow', 'city_intercept', 'city_special'];
const EXP_UPGRADES = ['extra_discipline', 'mastered_discipline', 'greater_strength', 'unseen', 'eyes_of_the_night', 'my_treasure'];

function minionPick(v: unknown, name: string): MinionPick {
  const m = obj(v, name);
  return { type: text(m.type, `${name}.type`, 40) as MinionPick['type'], name: text(m.name, `${name}.name`, 200) };
}

/**
 * Formen på ett bygge: bara kända fält, rätt JSON-typer och kända diskriminanter.
 * Reglerna (klaner, titlar, poäng) kontrollerar motorn (validateCharacterBuild).
 */
export function parseBuild(v: unknown): CharacterBuild {
  const b = obj(v, 'build');
  const minions = obj(b.minions, 'build.minions');
  const disguise = b.disguise === null || b.disguise === undefined ? null : text(b.disguise, 'build.disguise', 40);
  return {
    name: text(b.name, 'build.name', 200),
    concept: text(b.concept ?? '', 'build.concept'),
    clan: text(b.clan, 'build.clan', 40) as CharacterBuild['clan'],
    title: text(b.title, 'build.title', 40) as CharacterBuild['title'],
    disguise: disguise as CharacterBuild['disguise'],
    minions: {
      packageIndex: num(minions.packageIndex, 'build.minions.packageIndex'),
      picks: list(minions.picks, 'build.minions.picks', 10).map((p, i) => minionPick(p, `build.minions.picks[${i}]`)),
    },
    masteredDisciplines: list(b.masteredDisciplines, 'build.masteredDisciplines', 10).map(
      (d, i) => text(d, `build.masteredDisciplines[${i}]`, 40) as CharacterBuild['masteredDisciplines'][number],
    ),
    startingUpgrades: list(b.startingUpgrades, 'build.startingUpgrades', 4).map((raw, i): StartingUpgradeChoice => {
      const name = `build.startingUpgrades[${i}]`;
      const u = obj(raw, name);
      const option = num(u.option, `${name}.option`);
      const kind = text(u.kind, `${name}.kind`, 40);
      if (!UPGRADE_KINDS.includes(kind)) throw bad(`${name}.kind is unknown`);
      switch (kind) {
        case 'extra_discipline':
          return { option, kind, discipline: text(u.discipline, `${name}.discipline`, 40) as never };
        case 'stat':
          return { option, kind, stat: text(u.stat, `${name}.stat`, 40) as never };
        case 'minion':
          return { option, kind, minion: minionPick(u.minion, `${name}.minion`) };
        case 'city_special':
          return { option, kind, special: text(u.special, `${name}.special`, 60) };
        default:
          return { option, kind: kind as 'blood' | 'city_blood_flow' | 'city_intercept' };
      }
    }),
    expPurchases: list(b.expPurchases, 'build.expPurchases', 40).map((raw, i): ExpPurchase => {
      const name = `build.expPurchases[${i}]`;
      const p = obj(raw, name);
      const upgrade = text(p.upgrade, `${name}.upgrade`, 40);
      if (!EXP_UPGRADES.includes(upgrade)) throw bad(`${name}.upgrade is unknown`);
      if (upgrade === 'extra_discipline' || upgrade === 'mastered_discipline') {
        return { upgrade, discipline: text(p.discipline, `${name}.discipline`, 40) as never };
      }
      return { upgrade: upgrade as 'greater_strength' | 'unseen' | 'eyes_of_the_night' | 'my_treasure' };
    }),
  };
}

// ---------------------------------------------------------------------------
// Hjälpare

export function requireUser(ctx: ServerContext): string {
  if (!ctx.userId) throw new ApiError(401, 'unauthenticated', 'You are not signed in');
  return ctx.userId;
}

export async function requireMember(ctx: ServerContext, campaignId: string): Promise<Membership> {
  const m = await ctx.store.membership(campaignId, requireUser(ctx));
  // Samma svar för "finns inte" och "inte medlem": avslöjar inte andras kampanjer.
  if (!m) throw notFound('The campaign does not exist');
  return m;
}

export async function requireGm(ctx: ServerContext, campaignId: string): Promise<void> {
  const m = await requireMember(ctx, campaignId);
  if (m.role !== 'gm') throw forbidden('Only the GM can do that');
}

async function requireAdmin(ctx: ServerContext): Promise<string> {
  const user = requireUser(ctx);
  if (!(await ctx.store.isPlatformAdmin(user))) throw forbidden('Only the platform admin can do that');
  return user;
}

export async function loadGame(ctx: ServerContext, campaignId: string): Promise<LoadedGame> {
  const g = await ctx.store.load(campaignId);
  if (!g) throw notFound('The campaign has no game');
  return g;
}

function requirePlayer(m: Membership, state: GameState): PlayerId {
  if (!m.playerId) throw forbidden('You have no player in the campaign');
  const id = m.playerId as PlayerId;
  if (!state.players[id]) throw notFound('Your player does not exist in the game');
  return id;
}

export function windowOf(game: LoadedGame): RoundWindow {
  return {
    round: game.round.round,
    seed: game.round.seed,
    deadline: game.round.deadline,
    status: game.round.status === 'open' ? 'open' : 'closed',
    submissions: {},
  };
}

function saved(s: Submission | undefined): SavedSubmission | null {
  if (!s) return null;
  return {
    actions: s.actions,
    royalPrivilegesToSpend: s.royalPrivilegesToSpend,
    votes: { ...(s.votes ?? {}) },
    ...(s.sabbatScheme ? { sabbatScheme: { ...s.sabbatScheme.allocation } } : {}),
    locked: s.locked,
    updatedAt: s.updatedAt,
  };
}

export function content(ctx: ServerContext): Content {
  return ctx.content ?? DEFAULT_CONTENT;
}

/** Högst så många vampyrer per konto (skydd för lagringen, P17). */
export const MAX_CHARACTERS = 50;

/**
 * Läs, ändra och spara backloggen. Om någon annan sparade emellan (annan flik)
 * görs ändringen om på den nya versionen, några gånger (P16).
 */
async function changeBacklog<T>(
  ctx: ServerContext,
  user: string,
  change: (b: CharacterBacklog) => { backlog: CharacterBacklog; result: T } | { result: T },
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const stored = await ctx.store.getBacklog(user);
    const out = change(stored?.backlog ?? emptyBacklog(user));
    if (!('backlog' in out)) return out.result;
    if (await ctx.store.saveBacklog(user, out.backlog, stored?.revision ?? 0)) return out.result;
  }
  throw conflict('Your vampires were changed somewhere else at the same time. Try again.');
}

/**
 * Combat-chattar efter en sparad upplösning (C15). Ronden är redan sparad, så ett
 * fel här får aldrig öppna ronden igen; GM kan öppna chatten för hand.
 */
export async function combatChats(ctx: ServerContext, campaignId: string, state: GameState, final: boolean): Promise<void> {
  try {
    await syncCombatChats(ctx, campaignId, state, { final, by: requireUser(ctx) });
  } catch {
    // Se ovan.
  }
}

// ---------------------------------------------------------------------------
// Lobbyn (P21–P26)

/** Kartorna GM kan starta en kampanj på (P25). */
export const CAMPAIGN_MAPS: Readonly<Record<CampaignMapKey, MapTemplate>> = {
  british_isles: BRITISH_ISLES_MAP,
  test: TEST_MAP,
};

/** Motorns fel är skrivna i gemener; en mening till spelaren. */
const issuesText = (issues: readonly CreationIssue[]): string =>
  issues.map((i) => i.message.charAt(0).toUpperCase() + i.message.slice(1)).join('. ');

export async function requireLobby(ctx: ServerContext, campaignId: string): Promise<StoredLobby> {
  const l = await ctx.store.getLobby(campaignId);
  if (!l) throw notFound('The campaign has no lobby');
  return l;
}

/** Läs, ändra och spara lobbyn; görs om om någon annan sparade emellan (som changeBacklog). */
export async function changeLobby(
  ctx: ServerContext,
  campaignId: string,
  change: (lobby: CampaignLobby) => CampaignLobby,
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const stored = await requireLobby(ctx, campaignId);
    if (stored.started) throw conflict('The campaign has already started');
    if (await ctx.store.saveLobby(campaignId, change(stored.lobby), stored.revision)) return;
  }
  throw conflict('The campaign lobby was changed by someone else at the same time. Try again.');
}

/** Tak för GM:s karta (P27); skyddar lagringen, inte spelet. */
const MAX_SETUP_CITIES = 100;
const MAX_FEATURES_PER_CITY = 20;

const arr = (v: unknown, name: string, max: number): unknown[] => {
  if (!Array.isArray(v)) throw bad(`${name} must be a list`);
  if (v.length > max) throw bad(`${name}: at most ${max}`);
  return v;
};

function parseFeature(v: unknown, name: string): StartingFeature {
  const f = obj(v, name);
  return { key: str(f.key, `${name}.key`), name: text(f.name, `${name}.name`, 80), text: text(f.text, `${name}.text`, 500) };
}

/**
 * GM:s uppsättning (P27): bara formen kontrolleras här. Ett utkast får vara
 * ofullständigt; `checkCampaignSetup` säger vad som hindrar start.
 */
function parseSetup(v: unknown): CampaignSetupConfig {
  const s = obj(v, 'setup');
  const m = obj(s.map, 'setup.map');
  const cities = arr(m.cities, 'setup.map.cities', MAX_SETUP_CITIES).map((cv, i) => {
    const at = `setup.map.cities[${i}]`;
    const c = obj(cv, at);
    const sect = c.sect === undefined || c.sect === null ? undefined : (str(c.sect, `${at}.sect`) as Faction);
    if (sect !== undefined && !FACTIONS.includes(sect)) throw bad(`${at}.sect: unknown sect`);
    const pos = c.position === undefined ? undefined : obj(c.position, `${at}.position`);
    return {
      key: str(c.key, `${at}.key`),
      name: text(c.name, `${at}.name`, 80),
      isPort: c.isPort === true,
      seaRegions: arr(c.seaRegions, `${at}.seaRegions`, 20).map((r) => str(r, `${at}.seaRegions`)),
      stability: num(c.stability, `${at}.stability`),
      masquerade: num(c.masquerade, `${at}.masquerade`),
      intercept: num(c.intercept, `${at}.intercept`),
      bloodFlow: num(c.bloodFlow, `${at}.bloodFlow`),
      ...(pos ? { position: { x: num(pos.x, `${at}.position.x`), y: num(pos.y, `${at}.position.y`) } } : {}),
      ...(sect !== undefined ? { sect } : {}),
      problems: arr(c.problems ?? [], `${at}.problems`, MAX_FEATURES_PER_CITY).map((f, j) => parseFeature(f, `${at}.problems[${j}]`)),
      specials: arr(c.specials ?? [], `${at}.specials`, MAX_FEATURES_PER_CITY).map((f, j) => parseFeature(f, `${at}.specials[${j}]`)),
    };
  });
  const map: MapTemplate = {
    key: text(m.key ?? 'custom', 'setup.map.key', 60) || 'custom',
    name: text(m.name ?? 'Custom map', 'setup.map.name', 80),
    provisional: m.provisional === true,
    seaRegions: arr(m.seaRegions, 'setup.map.seaRegions', 50).map((rv, i) => {
      const r = obj(rv, `setup.map.seaRegions[${i}]`);
      return { key: str(r.key, 'seaRegion.key'), name: text(r.name, 'seaRegion.name', 80) };
    }),
    cities,
    adjacencies: arr(m.adjacencies, 'setup.map.adjacencies', MAX_SETUP_CITIES * 10).map((pv, i) => {
      const pair = arr(pv, `setup.map.adjacencies[${i}]`, 2);
      return [str(pair[0], 'adjacency'), str(pair[1], 'adjacency')] as const;
    }),
  };
  const placements: Record<string, string> = {};
  for (const [u, c] of Object.entries(obj(s.placements ?? {}, 'setup.placements'))) placements[u] = str(c, `setup.placements.${u}`);
  const artifacts: Record<string, ArtifactKey[]> = {};
  for (const [u, list] of Object.entries(obj(s.artifacts ?? {}, 'setup.artifacts'))) {
    artifacts[u] = arr(list, `setup.artifacts.${u}`, ARTIFACT_KEYS.length).map((k) => {
      const key = str(k, `setup.artifacts.${u}`);
      if (!(ARTIFACT_KEYS as readonly string[]).includes(key)) throw bad(`Unknown artifact ${key}`);
      return key as ArtifactKey;
    });
  }
  return { map, placements, artifacts };
}

/** GM:s lobby med uppsättningen och vad som hindrar start (P27, P29). */
export async function gmLobby(ctx: ServerContext, campaignId: string): Promise<GmLobbyResponse> {
  const stored = await requireLobby(ctx, campaignId);
  const members = await ctx.store.members(campaignId);
  const setup = stored.lobby.setup ?? null;
  return {
    campaignId,
    started: stored.started,
    rows: members.map((m) => {
      const seat = stored.lobby.seats.find((s) => s.userId === m.userId);
      return {
        ...m,
        assignment: stored.lobby.assignments[m.userId] ?? null,
        choice: seat ? { characterId: seat.characterId, build: seat.build } : null,
      };
    }),
    maps: (Object.keys(CAMPAIGN_MAPS) as CampaignMapKey[]).map((key) => ({
      key,
      cities: CAMPAIGN_MAPS[key].cities.map((c) => ({ key: c.key, name: c.name })),
    })),
    setup,
    setupIssues: setup ? startIssues(stored.lobby, setup, ctx) : null,
  };
}

/** Allt som hindrar start: spelare utan vampyr och uppsättningens fel (P29). */
function startIssues(lobby: CampaignLobby, setup: CampaignSetupConfig, ctx: ServerContext): string[] {
  const seated = new Set(lobby.seats.map((s) => s.userId));
  const waiting = Object.keys(lobby.assignments).filter((u) => !seated.has(u)).length;
  const out: string[] = [];
  if (waiting > 0) out.push(`${waiting} player${waiting === 1 ? ' has' : 's have'} not chosen a vampire yet`);
  const nameOf = new Map(lobby.seats.map((s, i) => [i, s.build.name]));
  for (const i of checkCampaignSetup(lobby, setup, content(ctx))) {
    const m = /^seats\[(\d+)\]/.exec(i.path);
    const who = m ? nameOf.get(Number(m[1])) : undefined;
    const msg = i.message.charAt(0).toUpperCase() + i.message.slice(1);
    out.push(who && !i.message.startsWith(who) ? `${who}: ${msg}` : msg);
  }
  return out;
}

/** Spelarens del av lobbyn. Bara den egna titeln och det egna valet (P24). */
async function playerLobby(ctx: ServerContext, user: string, campaignId: string): Promise<LobbyResponse> {
  const stored = await requireLobby(ctx, campaignId);
  const backlog = (await ctx.store.getBacklog(user))?.backlog ?? emptyBacklog(user);
  const seat = stored.lobby.seats.find((s) => s.userId === user);
  return {
    campaignId,
    started: stored.started,
    assignment: stored.lobby.assignments[user] ?? null,
    choice: seat ? { characterId: seat.characterId, build: seat.build } : null,
    eligible: eligibleCharacters(stored.lobby, backlog),
  };
}

// ---------------------------------------------------------------------------
// Operationer

export type Handler<K extends ApiRequest['op']> = (
  req: Extract<ApiRequest, { op: K }>,
  ctx: ServerContext,
) => Promise<ApiResponses[K]>;

const handlers: { [K in ApiRequest['op']]: Handler<K> } = {
  ...chatHandlers,
  ...gmHandlers,
  ...campaignHandlers,
  ...roundTimerHandlers,
  async campaigns(_req, ctx) {
    const user = requireUser(ctx);
    const list = await ctx.store.userCampaigns(user);
    if (!list.some((c) => c.stage === 'game')) return list;
    const rounds = await ctx.store.userRounds(user);
    // Rondens läge per startad kampanj (RT6): startsidan visar deadline och om listan är inlämnad.
    return list.map((c) => {
      const r = c.stage === 'game' ? rounds[c.campaignId] : undefined;
      return r ? { ...c, round: r } : c;
    });
  },

  async characters(_req, ctx) {
    const stored = await ctx.store.getBacklog(requireUser(ctx));
    return { characters: stored ? listCharacters(stored.backlog) : [] };
  },

  async character_save(req, ctx) {
    const user = requireUser(ctx);
    const build = parseBuild(req.build);
    const id = req.characterId === undefined ? null : (str(req.characterId, 'characterId') as CharacterId);
    return changeBacklog<CharacterSaveResponse>(ctx, user, (backlog) => {
      let next: CharacterBacklog;
      let characterId: CharacterId;
      if (id === null) {
        if (Object.keys(backlog.characters).length >= MAX_CHARACTERS) {
          throw conflict(`You can have at most ${MAX_CHARACTERS} vampires`);
        }
        const res = addCharacter(backlog, build, content(ctx));
        if (!res.ok) return { result: { ok: false, issues: [...res.issues] } };
        next = res.backlog;
        characterId = res.characterId;
      } else {
        if (!backlog.characters[id]) throw notFound('The vampire does not exist');
        const res = updateCharacter(backlog, id, build, content(ctx));
        if (!res.ok) return { result: { ok: false, issues: [...res.issues] } };
        next = res.backlog;
        characterId = id;
      }
      return { backlog: next, result: { ok: true, characterId, characters: listCharacters(next) } };
    });
  },

  async character_delete(req, ctx) {
    const user = requireUser(ctx);
    const id = str(req.characterId, 'characterId') as CharacterId;
    return changeBacklog(ctx, user, (backlog) => {
      const res = removeCharacter(backlog, id);
      if (!res.ok) throw notFound('The vampire does not exist');
      return { backlog: res.backlog, result: { characters: listCharacters(res.backlog) } };
    });
  },

  async screen(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    const m = await requireMember(ctx, campaignId);
    const game = await loadGame(ctx, campaignId);
    const playerId = requirePlayer(m, game.state);
    const view = buildPlayerView(game.state, content(ctx), playerId, { events: game.previousEvents });
    const subs = game.round.round === game.state.round ? await ctx.store.listSubmissions(campaignId, game.round.round) : {};
    const settings = await ctx.store.roundSettings(campaignId);
    return {
      campaignId,
      round: game.state.round,
      phase: game.state.phase,
      window: { status: game.round.status, deadline: game.round.deadline, autoResolve: settings?.autoResolve ?? false },
      view,
      // Bara den egna listan, aldrig andras.
      submission: saved(subs[playerId]),
    };
  },

  async status(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireMember(ctx, campaignId);
    let game = await loadGame(ctx, campaignId);
    let settings = await ctx.store.roundSettings(campaignId);
    // Deadline passerad i en automatisk kampanj: lös nu i stället för att vänta på
    // nästa tick (RT5). Bara en av de samtidiga anropen vinner (game_close_round).
    if (settings?.autoResolve && game.round.status === 'open' && ctx.now() >= game.round.deadline) {
      if ((await advanceRound(ctx, campaignId)) !== 'skipped') {
        game = await loadGame(ctx, campaignId);
        settings = await ctx.store.roundSettings(campaignId);
      }
    }
    return {
      round: game.state.round,
      phase: game.state.phase,
      windowStatus: game.round.status,
      deadline: game.round.deadline,
      autoResolve: settings?.autoResolve ?? false,
    };
  },

  async submit(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    const round = int(req.round, 'round', 1);
    const actions = parseActions(req.actions);
    const royalPrivilegesToSpend = int(req.royalPrivilegesToSpend ?? 0, 'royalPrivilegesToSpend');
    const votes = parseVotes(req.votes);
    const scheme = parseScheme(req.sabbatScheme);
    const m = await requireMember(ctx, campaignId);
    const game = await loadGame(ctx, campaignId);
    const playerId = requirePlayer(m, game.state);
    if (round !== game.state.round || game.round.round !== round) {
      throw conflict(`The round has changed: the current round is ${game.state.round}`);
    }
    const now = ctx.now();
    const res = submitActions(windowOf(game), game.state, {
        playerId,
        actions,
        royalPrivilegesToSpend,
        ...(votes ? { votes } : {}),
        ...(scheme ? { sabbatScheme: { allocation: scheme as Record<PlayerId, number> } } : {}),
      },
      now,
      {
      content: content(ctx),
    });
    if (!res.ok) return { ok: false, errors: res.validation.errors.map((e) => e.message) };
    const sub = res.window.submissions[playerId]!;
    // Confirm = spara + lås i ett steg (P5).
    const ok = await ctx.store.saveSubmission(campaignId, round, playerId, { ...sub, locked: true, updatedAt: now });
    if (!ok) return { ok: false, errors: ['The round is closed for submissions'] };
    return { ok: true };
  },

  async unlock(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    const round = int(req.round, 'round', 1);
    const m = await requireMember(ctx, campaignId);
    const game = await loadGame(ctx, campaignId);
    const playerId = requirePlayer(m, game.state);
    if (round !== game.round.round) throw conflict(`The round has changed: the current round is ${game.state.round}`);
    const now = ctx.now();
    if (game.round.status !== 'open' || now >= game.round.deadline) throw conflict('The round is closed for submissions');
    const sub = (await ctx.store.listSubmissions(campaignId, round))[playerId];
    if (sub && sub.locked) {
      const ok = await ctx.store.saveSubmission(campaignId, round, playerId, { ...sub, locked: false, updatedAt: now });
      if (!ok) throw conflict('The round is closed for submissions');
    }
    return { ok: true };
  },

  async gm_create_campaign(req, ctx) {
    // Alla inloggade får skapa kampanjer och blir GM i dem (P32).
    const user = requireUser(ctx);
    await requireCampaignQuota(ctx, user);
    const name = str(req.name, 'name').trim();
    const base = req.demo ? DEMO_INPUT : req.input;
    if (!base) throw bad('Provide demo: true or input');
    const campaignId = ctx.newId();
    const input: CreateGameInput = { ...base, campaignId, seed: ctx.randomSeed() };
    let state: GameState;
    try {
      state = startGame(createGameState(input, content(ctx)), content(ctx));
    } catch (e) {
      throw bad(`Invalid campaign: ${(e as Error).message}`);
    }
    await ctx.store.createCampaign({
      campaignId,
      name,
      createdBy: user,
      state,
      seed: ctx.randomSeed(),
      deadline: ctx.now() + hours(req.deadlineHours) * 3_600_000,
    });
    await ctx.store.saveRoundSettings(campaignId, { autoResolve: true, roundHours: hours(req.deadlineHours) });
    return { campaignId, players: sortedIds(state.players).map((id) => ({ playerId: id, name: state.players[id]!.name })) };
  },

  async gm_assign(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const role: CampaignRole = req.role === 'gm' ? 'gm' : req.role === 'player' ? 'player' : (() => { throw bad('role must be gm or player'); })();
    const userId = await ctx.store.userIdByEmail(str(req.email, 'email'));
    if (!userId) throw notFound('No user with that email address');
    const playerId = req.playerId ?? null;
    if (playerId !== null) {
      const game = await loadGame(ctx, campaignId);
      if (!game.state.players[playerId as PlayerId]) throw bad(`Unknown player ${playerId}`);
    } else if (role === 'player') {
      throw bad('A player must have a playerId');
    }
    await ctx.store.assignMember({ campaignId, userId, role, playerId, displayName: req.displayName ?? null });
    return { ok: true };
  },

  async lobby(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireMember(ctx, campaignId);
    return playerLobby(ctx, requireUser(ctx), campaignId);
  },

  async lobby_choose(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    const characterId = str(req.characterId, 'characterId') as CharacterId;
    const user = requireUser(ctx);
    await requireMember(ctx, campaignId);
    const backlog = (await ctx.store.getBacklog(user))?.backlog ?? emptyBacklog(user);
    await changeLobby(ctx, campaignId, (lobby) => {
      // Ett nytt val ersätter det gamla (P23).
      const res = joinCampaign(leaveCampaign(lobby, user), backlog, { kind: 'existing', characterId }, content(ctx));
      if (!res.ok) throw bad(issuesText(res.issues));
      return res.lobby;
    });
    return playerLobby(ctx, user, campaignId);
  },

  async lobby_leave(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    const user = requireUser(ctx);
    await requireMember(ctx, campaignId);
    await changeLobby(ctx, campaignId, (lobby) => leaveCampaign(lobby, user));
    return playerLobby(ctx, user, campaignId);
  },

  async gm_create_lobby(req, ctx) {
    // Alla inloggade får skapa kampanjer och blir GM i dem (P32).
    const user = requireUser(ctx);
    const name = str(req.name, 'name').trim();
    if (!name) throw bad('The campaign needs a name');
    if (name.length > 80) throw bad('The name can have at most 80 characters');
    await requireCampaignQuota(ctx, user);
    const maxPlayers = req.maxPlayers === undefined ? undefined : int(req.maxPlayers, 'maxPlayers', 1);
    if (maxPlayers !== undefined && maxPlayers > 20) throw bad('At most 20 players');
    const campaignId = ctx.newId();
    const lobby = createLobby(campaignId, maxPlayers === undefined ? {} : { maxPlayers });
    await ctx.store.createLobby({ campaignId, name, createdBy: user, lobby });
    return { campaignId };
  },

  async gm_assign_title(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const userId = await ctx.store.userIdByEmail(str(req.email, 'email'));
    if (!userId) throw notFound('No user with that email address');
    const title = req.title === null ? null : (str(req.title, 'title') as Title);
    const disguise = req.disguise === undefined || req.disguise === null ? null : (str(req.disguise, 'disguise') as DisguiseTitle);
    await changeLobby(ctx, campaignId, (lobby) => {
      if (title === null) {
        // Ta bort titeln (och spelarens val), t.ex. om spelaren inte ska vara med.
        const { [userId]: _removed, ...assignments } = lobby.assignments;
        return { ...leaveCampaign(lobby, userId), assignments };
      }
      const res = assignTitle(lobby, userId, { title, disguise });
      if (!res.ok) throw bad(issuesText(res.issues));
      return res.lobby;
    });
    // Medlem utan spelar-id, så att kampanjen syns på spelarens startsida. En GM förblir GM.
    const existing = await ctx.store.membership(campaignId, userId);
    await ctx.store.assignMember({
      campaignId,
      userId,
      role: existing?.role ?? 'player',
      playerId: null,
      displayName: req.displayName ?? null,
    });
    return { ok: true };
  },

  async gm_lobby(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    return gmLobby(ctx, campaignId);
  },

  async gm_setup_save(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const setup = parseSetup(req.setup);
    await changeLobby(ctx, campaignId, (lobby) => ({ ...lobby, setup }));
    return gmLobby(ctx, campaignId);
  },

  async gm_map_sources(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    // Bara kampanjer där användaren är GM, och bara kartan (inga placeringar eller artefakter).
    const others = (await ctx.store.userCampaigns(requireUser(ctx))).filter((c) => c.role === 'gm' && c.campaignId !== campaignId);
    const maps: GmMapSource[] = [];
    for (const c of others) {
      const map = (await ctx.store.getLobby(c.campaignId))?.lobby.setup?.map;
      if (map) maps.push({ campaignId: c.campaignId, campaignName: c.name, map });
    }
    return { maps };
  },

  async gm_add_player(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const stored = await requireLobby(ctx, campaignId);
    if (stored.started) throw conflict('The campaign has already started');
    const userId = await ctx.store.userIdByEmail(str(req.email, 'email'));
    if (!userId) throw notFound('No user with that email address');
    const existing = await ctx.store.membership(campaignId, userId);
    if (!existing) {
      await ctx.store.assignMember({ campaignId, userId, role: 'player', playerId: null, displayName: req.displayName ?? null });
    }
    return gmLobby(ctx, campaignId);
  },

  async gm_randomize_titles(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const counts: Partial<Record<Title, number>> = {};
    for (const [t, n] of Object.entries(obj(req.counts, 'counts'))) {
      if (!(TITLES as readonly string[]).includes(t)) throw bad(`Unknown title ${t}`);
      counts[t as Title] = int(n, `counts.${t}`);
    }
    // Alla spelare i kampanjen, och den som redan har titel (t.ex. en GM som spelar).
    const members = await ctx.store.members(campaignId);
    await changeLobby(ctx, campaignId, (lobby) => {
      const users = members.filter((m) => m.role === 'player' || lobby.assignments[m.userId] !== undefined).map((m) => m.userId);
      const res = randomizeTitles(users, counts, ctx.randomSeed(), lobby.config.allowedTitles);
      if (!res.ok) throw bad(issuesText(res.issues));
      // En spelare som valt vampyr med en annan titel får välja om (K12).
      const seats = lobby.seats.filter((s) => {
        const a = res.value[s.userId];
        return a !== undefined && a.title === s.build.title && a.disguise === s.build.disguise;
      });
      return { ...lobby, assignments: res.value, seats };
    });
    return gmLobby(ctx, campaignId);
  },

  async gm_start_campaign(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const stored = await requireLobby(ctx, campaignId);
    if (stored.started) throw conflict('The campaign has already started');
    // Utan placering i anropet gäller GM:s sparade uppsättning (P29); annars som förut (P25).
    const fromSetup = req.placements === undefined;
    const setup = stored.lobby.setup;
    if (fromSetup && !setup) throw bad('Save the campaign setup first, or give placements');
    const mapKey = (req.map ?? 'british_isles') as CampaignMapKey;
    const map = fromSetup ? setup!.map : Object.hasOwn(CAMPAIGN_MAPS, mapKey) ? CAMPAIGN_MAPS[mapKey] : undefined;
    if (!map) throw bad(`Unknown map ${String(req.map)}`);
    const rawPlacements = fromSetup ? {} : obj(req.placements, 'placements');
    const members = await ctx.store.members(campaignId);
    const emailOf = new Map(members.map((m) => [m.userId, m.email]));
    const byEmail = new Map(members.flatMap((m) => (m.email ? [[m.email.toLowerCase(), m.userId] as const] : [])));

    // Alla med titel måste ha valt vampyr; annars startar kampanjen utan dem av misstag.
    const seated = new Set(stored.lobby.seats.map((s) => s.userId));
    const waiting = Object.keys(stored.lobby.assignments).filter((u) => !seated.has(u));
    if (waiting.length > 0) {
      throw conflict(
        `Not everyone has chosen a vampire: ${waiting.map((u) => emailOf.get(u) ?? u).join(', ')}. ` +
          'Wait for them, or remove their title.',
      );
    }

    const placements: Record<string, { location: string }> = {};
    if (fromSetup) for (const [u, city] of Object.entries(pickSeated(stored.lobby, setup!.placements))) placements[u] = { location: city };
    for (const [email, city] of Object.entries(rawPlacements)) {
      const userId = byEmail.get(email.trim().toLowerCase());
      if (!userId) throw bad(`${email} is not in the campaign`);
      placements[userId] = { location: str(city, `placements.${email}`) };
    }

    const built = buildCampaignInput(
      {
        lobby: stored.lobby,
        seed: ctx.randomSeed(),
        map,
        placements,
        ...(fromSetup ? { artifacts: pickSeated(stored.lobby, setup!.artifacts) } : {}),
      },
      content(ctx),
    );
    if (!built.ok) {
      // Sökvägen seats[i] säger GM inget; byt mot spelarens e-post.
      throw bad(
        built.issues
          .map((i) => {
            const m = /^seats\[(\d+)\]\.?(.*)$/.exec(i.path);
            const seat = m ? stored.lobby.seats[Number(m[1])] : undefined;
            const who = seat ? (emailOf.get(seat.userId) ?? seat.userId) : null;
            return who ? `${who}: ${i.message}` : i.message;
          })
          .join('. '),
      );
    }
    let state: GameState;
    try {
      state = startGame(createGameState(built.value.input, content(ctx)));
    } catch (e) {
      throw bad(`Invalid campaign: ${(e as Error).message}`);
    }
    const ok = await ctx.store.startCampaign({
      campaignId,
      expectedRevision: stored.revision,
      state,
      seed: ctx.randomSeed(),
      deadline: ctx.now() + hours(req.deadlineHours) * 3_600_000,
      players: built.value.playerIds,
    });
    if (!ok) throw conflict('The lobby changed while the campaign was starting. Try again.');
    // Första rondens längd blir kampanjens rondlängd; automatisk upplösning är på (RT2).
    await ctx.store.saveRoundSettings(campaignId, { autoResolve: true, roundHours: hours(req.deadlineHours) });
    return {
      campaignId,
      players: Object.entries(built.value.playerIds).map(([userId, playerId]) => ({
        playerId,
        name: state.players[playerId]!.name,
        email: emailOf.get(userId) ?? null,
      })),
    };
  },

  async gm_status(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const game = await loadGame(ctx, campaignId);
    const subs = await ctx.store.listSubmissions(campaignId, game.round.round);
    const assigned = new Set(await ctx.store.assignedPlayers(campaignId));
    return {
      round: game.state.round,
      phase: game.state.phase,
      windowStatus: game.round.status,
      deadline: game.round.deadline,
      players: expectedPlayers(game.state).map((id) => ({
        playerId: id,
        name: game.state.players[id]!.name,
        assigned: assigned.has(id),
        submitted: subs[id] !== undefined,
        locked: subs[id]?.locked === true,
      })),
    };
  },

  async gm_resolve(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const deadlineHours = hours(req.deadlineHours);
    const game = await loadGame(ctx, campaignId);
    const round = game.round.round;
    if (game.round.status !== 'open' || game.state.phase !== 'submission') {
      throw conflict(`Round ${round} is not open (${game.round.status})`);
    }
    // Stäng först: från och med nu nekas inlämning atomiskt i databasen (P8).
    if (!(await ctx.store.closeRound(campaignId, round))) throw conflict(`Round ${round} is already being resolved`);
    try {
      const stored = await ctx.store.listSubmissions(campaignId, round);
      const window: RoundWindow = { ...windowOf(game), submissions: stored as Record<PlayerId, Submission> };
      const { submissions } = closeWindow(window, game.state);
      const result = resolveRound(game.state, submissions, game.round.seed, { content: content(ctx) });
      if (result.status === 'suspended') {
        const ok = await ctx.store.commitRound({
          campaignId,
          expectedVersion: game.version,
          round,
          outcome: 'suspended',
          state: null,
          events: [],
          resolution: result.resolution,
          next: null,
        });
        if (!ok) throw conflict('Could not save the paused resolution');
        // En strid som pausar upplösningen (Stand-off) får sin chatt nu (C15).
        await combatChats(ctx, campaignId, result.resolution.state, false);
        return { status: 'suspended', round, interrupts: result.interrupts.length };
      }
      const next =
        result.state.phase === 'submission'
          ? { round: result.state.round, seed: ctx.randomSeed(), deadline: ctx.now() + deadlineHours * 3_600_000 }
          : null;
      const ok = await ctx.store.commitRound({
        campaignId,
        expectedVersion: game.version,
        round,
        outcome: 'resolved',
        state: result.state,
        events: result.resolution.events,
        resolution: null,
        next,
      });
      if (!ok) throw conflict('The game changed during resolution');
      await combatChats(ctx, campaignId, result.state, true);
      return { status: 'resolved', round, nextRound: next?.round ?? null, events: result.resolution.events.length };
    } catch (e) {
      // Inget sparades: öppna ronden igen så att GM kan försöka på nytt.
      await ctx.store.reopenRound(campaignId, round);
      if (e instanceof ApiError) throw e;
      throw new ApiError(500, 'internal', `Resolution failed: ${(e as Error).message}`);
    }
  },

  async gm_events(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const game = await loadGame(ctx, campaignId);
    const round = req.round === undefined ? game.state.round - 1 : int(req.round, 'round', 1);
    const events = await ctx.store.roundEvents(campaignId, round);
    if (!events) throw notFound(`Round ${round} is not resolved`);
    return { round, events };
  },

  async admin_create_user(req, ctx) {
    await requireAdmin(ctx);
    const email = str(req.email, 'email').trim();
    const password = str(req.password, 'password');
    if (password.length < 8) throw bad('The password must have at least 8 characters');
    const userId = await ctx.auth.createUser(email, password, req.displayName);
    return { userId };
  },
};

/** Kör en operation. Kastar `ApiError` för fel som klienten ska se. */
export async function handle<K extends ApiRequest['op']>(
  req: Extract<ApiRequest, { op: K }>,
  ctx: ServerContext,
): Promise<ApiResponses[K]> {
  if (typeof req !== 'object' || req === null || typeof req.op !== 'string' || !(req.op in handlers)) {
    throw bad('Unknown operation');
  }
  const h = handlers[req.op] as Handler<K>;
  return h(req, ctx);
}
