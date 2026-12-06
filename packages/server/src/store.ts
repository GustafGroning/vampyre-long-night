/**
 * Lagringen bakom spelservern. Varje metod är en atomisk operation; i Supabase
 * motsvarar de RPC-funktionerna i `supabase/migrations/20261121170000_game_server.sql`.
 */
import type { CampaignLobby, CharacterBacklog, GameState, RoundEvent, RoundResolution, Submission } from '@vampyre/engine';
import type { RoundReview } from './api.js';
import type { CampaignRole, CampaignSummary, RoundStatus } from './api.js';

export interface Membership {
  role: CampaignRole;
  playerId: string | null;
}

export interface StoredRound {
  round: number;
  seed: string;
  /** Epoch ms. */
  deadline: number;
  status: RoundStatus;
  /** GM:s strykningar och rättelser medan ronden granskas (G2). */
  review?: RoundReview | null;
}

export interface LoadedGame {
  state: GameState;
  /** Räknas upp vid varje commit (optimistisk låsning, P8). */
  version: number;
  /** Senaste ronden (öppen, stängd, pausad eller löst om spelet är slut). */
  round: StoredRound;
  /** Events från senast lösta ronden före state.round. */
  previousEvents: RoundEvent[];
}

export interface CommitArgs {
  campaignId: string;
  expectedVersion: number;
  round: number;
  outcome: 'resolved' | 'suspended';
  state: GameState | null;
  events: RoundEvent[];
  resolution: RoundResolution | null;
  next: { round: number; seed: string; deadline: number } | null;
}

/** Spelarens backlog med revision för optimistisk låsning (P16). */
export interface StoredBacklog {
  backlog: CharacterBacklog;
  revision: number;
}

export interface Store {
  userCampaigns(userId: string): Promise<CampaignSummary[]>;
  membership(campaignId: string, userId: string): Promise<Membership | null>;
  isPlatformAdmin(userId: string): Promise<boolean>;
  userIdByEmail(email: string): Promise<string | null>;
  load(campaignId: string): Promise<LoadedGame | null>;
  /** Spelar-id som har en användare kopplad. */
  assignedPlayers(campaignId: string): Promise<string[]>;
  /** Events för en given (löst) rond. */
  roundEvents(campaignId: string, round: number): Promise<RoundEvent[] | null>;
  listSubmissions(campaignId: string, round: number): Promise<Record<string, Submission>>;
  /** Sparar bara om ronden är öppen. false = stängd. */
  saveSubmission(campaignId: string, round: number, playerId: string, submission: Submission): Promise<boolean>;
  /** open → closed. false = ronden var inte öppen. */
  closeRound(campaignId: string, round: number): Promise<boolean>;
  /** closed → open (om upplösningen misslyckades). */
  reopenRound(campaignId: string, round: number): Promise<boolean>;
  /** Sparar en löst eller pausad rond atomiskt. false = versionen har ändrats. */
  commitRound(args: CommitArgs): Promise<boolean>;
  createCampaign(args: {
    campaignId: string;
    name: string;
    createdBy: string;
    state: GameState;
    seed: string;
    deadline: number;
  }): Promise<void>;
  assignMember(args: {
    campaignId: string;
    userId: string;
    role: CampaignRole;
    playerId: string | null;
    displayName: string | null;
  }): Promise<void>;
  /** Spelarens vampyrer utan kampanj, eller null om hon inte sparat någon än. */
  getBacklog(userId: string): Promise<StoredBacklog | null>;
  /** 0 = skapa. false = någon annan sparade emellan (eller den fanns redan). */
  saveBacklog(userId: string, backlog: CharacterBacklog, expectedRevision: number): Promise<boolean>;
  /** Ny kampanj i lobbyläge (status setup, ingen state). Skaparen blir gm. */
  createLobby(args: { campaignId: string; name: string; createdBy: string; lobby: CampaignLobby }): Promise<void>;
  getLobby(campaignId: string): Promise<StoredLobby | null>;
  /** false = någon annan sparade emellan, eller kampanjen har startat. */
  saveLobby(campaignId: string, lobby: CampaignLobby, expectedRevision: number): Promise<boolean>;
  /** Låser lobbyn, sparar state och första ronden och kopplar spelar-id, atomiskt. false = lobbyn ändrades. */
  startCampaign(args: StartCampaignArgs): Promise<boolean>;
  members(campaignId: string): Promise<CampaignMember[]>;
  /** Sparar GM:s granskning. false = ronden är inte stängd (G2). */
  saveReview(campaignId: string, round: number, review: RoundReview): Promise<boolean>;
  /** closed → open med ny deadline (G6). false = ronden var inte stängd. */
  reopenRoundUntil(campaignId: string, round: number, deadline: number): Promise<boolean>;
  /** Sparar state utanför en upplösning (GM:s debattschema, G9). false = versionen har ändrats. */
  saveState(campaignId: string, expectedVersion: number, state: GameState): Promise<boolean>;
  /** Tar bort en medlem som inte är GM (G11). false = fanns inte, eller är GM. */
  removeMember(campaignId: string, userId: string): Promise<boolean>;
}

/** Kampanjens lobby med revision för optimistisk låsning (P21). */
export interface StoredLobby {
  lobby: CampaignLobby;
  revision: number;
  /** Kampanjen har startat; lobbyn ändras inte längre. */
  started: boolean;
}

export interface CampaignMember {
  userId: string;
  email: string | null;
  displayName: string | null;
  role: CampaignRole;
  /** Motorns spelar-id, om användaren spelar en vampyr. */
  playerId?: string | null;
}

export interface StartCampaignArgs {
  campaignId: string;
  expectedRevision: number;
  state: GameState;
  seed: string;
  deadline: number;
  /** Användare → motorns spelar-id. */
  players: Record<string, string>;
}

/** Skapar användarkonton (Supabase Auth admin-API). */
export interface AuthAdmin {
  createUser(email: string, password: string, displayName?: string): Promise<string>;
}
