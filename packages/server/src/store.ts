/**
 * Lagringen bakom spelservern. Varje metod är en atomisk operation; i Supabase
 * motsvarar de RPC-funktionerna i `supabase/migrations/20261121170000_game_server.sql`.
 */
import type { CampaignLobby, CharacterBacklog, GameState, RoundEvent, RoundResolution, Submission } from '@vampyre/engine';
import type { CampaignRole, CampaignRoundInfo, CampaignSummary, ChatKind, RoundReview, RoundSettings, RoundStatus } from './api.js';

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

  // Chattar (supabase/migrations/20261202150000_game_chat.sql, C1–C14)
  /** Alla chattar i kampanjen, med olästa för användaren. Servern filtrerar synligheten. */
  chatChannels(campaignId: string, userId: string): Promise<StoredChatChannel[]>;
  chatChannel(campaignId: string, channelId: string): Promise<StoredChatChannel | null>;
  /**
   * Skapar chatten. Andra än combat-chattar med exakt samma medlemmar nekas
   * atomiskt (unikt index, C3) och den befintliga chattens id returneras. Samma
   * för en combat-chatt vars `combatId` redan har en chatt (C15).
   */
  chatCreate(args: ChatCreateArgs): Promise<{ created: true } | { created: false; existingId: string }>;
  /** Skapar "Ask the GM" för de spelare som saknar en chatt med bara sig själva (C6). */
  chatEnsureAskGm(campaignId: string, playerIds: string[], at: number): Promise<void>;
  /**
   * Äldst först. Med `after`: de första `limit` efter id:t. Annars de senaste
   * `limit` (före `before` om satt).
   */
  chatMessages(channelId: string, q: { after?: number; before?: number; limit: number }): Promise<StoredChatMessage[]>;
  /** null = chatten finns inte eller är avslutad. */
  chatPost(args: ChatPostArgs): Promise<StoredChatMessage | null>;
  /** Läst t.o.m. meddelandet (flyttas bara framåt). */
  chatMarkRead(channelId: string, userId: string, messageId: number): Promise<void>;
  /** false = chatten finns inte eller var redan avslutad. */
  chatClose(channelId: string, at: number): Promise<boolean>;
  /** Sparar GM:s granskning. false = ronden är inte stängd (G2). */
  saveReview(campaignId: string, round: number, review: RoundReview): Promise<boolean>;
  /** closed → open med ny deadline (G6). false = ronden var inte stängd. */
  reopenRoundUntil(campaignId: string, round: number, deadline: number): Promise<boolean>;
  /** Sparar state utanför en upplösning (GM:s debattschema, G9). false = versionen har ändrats. */
  saveState(campaignId: string, expectedVersion: number, state: GameState): Promise<boolean>;
  /** Tar bort en medlem som inte är GM (G11). false = fanns inte, eller är GM. */
  removeMember(campaignId: string, userId: string): Promise<boolean>;

  // Inbjudningslänkar (supabase/migrations/20261213120000_campaign_invites.sql, P35)
  /** Kampanjens giltiga token, eller null. */
  inviteToken(campaignId: string): Promise<string | null>;
  /** Ny token (ersätter den gamla), eller null = återkalla. */
  setInviteToken(campaignId: string, token: string | null, createdBy: string): Promise<void>;
  /** Kampanjen bakom en token, eller null om den inte gäller. */
  inviteCampaign(token: string): Promise<{ campaignId: string; name: string } | null>;
  /** Tar bort en kampanj som inte startat, med lobby, medlemmar och länk (P37). false = startad eller finns inte. */
  deleteLobby(campaignId: string): Promise<boolean>;
  // Rondens klocka (supabase/migrations/20261213130000_round_timer.sql, RT1–RT8)
  /** null = kampanjen har inget spel. */
  roundSettings(campaignId: string): Promise<RoundSettings | null>;
  /** false = kampanjen har inget spel. */
  saveRoundSettings(campaignId: string, settings: RoundSettings): Promise<boolean>;
  /** Kampanjer med automatisk upplösning vars öppna rond har passerat deadline eller där alla kopplade spelare låst. */
  dueRounds(now: number): Promise<string[]>;
  /** Startsidan: aktuell rond per startad kampanj där användaren är med. */
  userRounds(userId: string): Promise<Record<string, CampaignRoundInfo>>;
}

export interface StoredChatChannel {
  id: string;
  campaignId: string;
  kind: ChatKind;
  /** Spelar-id, sorterade och unika. GM räknas inte (GM är med i alla, C2). */
  members: string[];
  title: string | null;
  /** Motorns combat-id för en automatisk combat-chatt (C15), annars null. */
  combatId: string | null;
  /** Epoch ms. */
  createdAt: number;
  closedAt: number | null;
  lastMessageAt: number | null;
  /** Meddelanden från andra än användaren efter användarens läsmarkör (bara i chatChannels). */
  unread: number;
}

export interface ChatCreateArgs {
  id: string;
  campaignId: string;
  kind: ChatKind;
  members: string[];
  title: string | null;
  /** Bara combat: striden chatten hör till. Samma strid får bara en chatt (C15). */
  combatId?: string | null;
  createdBy: string;
  at: number;
}

export interface StoredChatMessage {
  id: number;
  channelId: string;
  authorUser: string;
  /** null = GM skrev. */
  authorPlayer: string | null;
  /** Vampyrens namn när meddelandet skrevs, eller null för GM. */
  authorName: string | null;
  body: string;
  at: number;
}

export interface ChatPostArgs {
  channelId: string;
  authorUser: string;
  authorPlayer: string | null;
  authorName: string | null;
  body: string;
  at: number;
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
  /** Motorns spelar-id, eller null (lobbyn, eller GM utan spelare). */
  playerId: string | null;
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
