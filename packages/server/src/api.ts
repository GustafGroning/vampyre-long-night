/**
 * Spelserverns API: det som skickas mellan klienten och edge-funktionen `game`.
 * Bara typer, så att webben kan importera dem utan att dra in serverkod.
 *
 * Alla anrop är `POST /functions/v1/game` med `{ op, ... }` och användarens JWT.
 * Svar: 200 med operationens svar, eller 4xx/5xx med `{ error: { code, message } }`.
 */
import type {
  CampaignSetupConfig,
  CharacterBuild,
  CharacterSheet,
  CreateGameInput,
  CreationIssue,
  DisguiseTitle,
  PlayerView,
  RoundEvent,
  SubmittedAction,
  Title,
  TitleAssignment,
} from '@vampyre/engine';

export type CampaignRole = 'gm' | 'player';
export type RoundStatus = 'open' | 'closed' | 'resolved' | 'suspended';

export interface CampaignSummary {
  campaignId: string;
  name: string;
  role: CampaignRole;
  /** Motorns spelar-id (`player-3`), eller null om användaren inte har någon spelare. */
  playerId: string | null;
  /** `lobby`: kampanjen har inte startat, spelarna väljer vampyr (P22). */
  stage: CampaignStage;
}

export type CampaignStage = 'lobby' | 'game';

/** Spelarens inlämnade lista, som motorn sparade den. */
export interface SavedSubmission {
  actions: SubmittedAction[];
  royalPrivilegesToSpend: number;
  /** Röster i rondens debatt i Vampiric Society (alternativ -> antal). */
  votes: Record<string, number>;
  /** Sabbat schemes: spelarens förslag på fördelning (spelare -> extra actions), om det finns (C2). */
  sabbatScheme?: Record<string, number>;
  locked: boolean;
  /** Epoch ms. */
  updatedAt: number;
}

export interface ScreenResponse {
  campaignId: string;
  round: number;
  phase: string;
  window: { status: RoundStatus; deadline: number };
  /** Spelarens filtrerade vy (buildPlayerView). Aldrig GameState. */
  view: PlayerView;
  /** Spelarens lista i aktuell rond, eller null om inget är inlämnat. */
  submission: SavedSubmission | null;
}

/** Billig koll för att se om ronden har bytts (P6). */
export interface StatusResponse {
  round: number;
  phase: string;
  windowStatus: RoundStatus;
}

export type SubmitResponse = { ok: true } | { ok: false; errors: string[] };

export interface GmPlayerStatus {
  playerId: string;
  name: string;
  /** Användaren som spelar, om någon är kopplad. */
  assigned: boolean;
  submitted: boolean;
  locked: boolean;
}

export interface GmStatusResponse {
  round: number;
  phase: string;
  windowStatus: RoundStatus;
  deadline: number;
  players: GmPlayerStatus[];
}

export type GmResolveResponse =
  | { status: 'resolved'; round: number; nextRound: number | null; events: number }
  | { status: 'suspended'; round: number; interrupts: number };

/** Spelarens vampyrer utan kampanj (P16–P17), i skapandeordning. */
export interface CharactersResponse {
  characters: CharacterSheet[];
}

/** Ogiltigt bygge sparas inte; `issues` är motorns fel med `path` (validateCharacterBuild). */
export type CharacterSaveResponse =
  | ({ ok: true; characterId: string } & CharactersResponse)
  | { ok: false; issues: CreationIssue[] };

/** Den valda vampyren i lobbyn (en kopia av bygget, K11). */
export interface LobbyChoice {
  characterId: string;
  build: CharacterBuild;
}

/** Spelarens del av lobbyn: bara den egna titeln och det egna valet (P24). */
export interface LobbyResponse {
  campaignId: string;
  started: boolean;
  /** Titeln GM gett spelaren, eller null om GM inte gjort det än. */
  assignment: TitleAssignment | null;
  choice: LobbyChoice | null;
  /** Spelarens vampyrer med exakt den titeln (och förklädnaden). */
  eligible: CharacterSheet[];
}

export interface GmLobbyRow {
  userId: string;
  email: string | null;
  displayName: string | null;
  role: CampaignRole;
  assignment: TitleAssignment | null;
  choice: LobbyChoice | null;
}

export interface GmLobbyResponse {
  campaignId: string;
  started: boolean;
  rows: GmLobbyRow[];
  /** Städerna på kartorna som kan väljas vid start (P25). */
  maps: { key: CampaignMapKey; cities: { key: string; name: string }[] }[];
  /** GM:s sparade uppsättning (P27), eller null om GM inte sparat någon. */
  setup: CampaignSetupConfig | null;
  /** Vad som hindrar start med den sparade uppsättningen (P29). Tom = kan starta. Null utan uppsättning. */
  setupIssues: string[] | null;
}

export type CampaignMapKey = 'british_isles' | 'test';

// ---------------------------------------------------------------------------
// Chattar (docs/backend/chat-plan.md, beslut C1–C14 i docs/decisions/chat.md)

/**
 * `group`: skapad av en spelare. `gm`: skapad av GM. `ask_gm`: automatisk, en per spelare.
 * `combat`: tillfällig under en strid; undantagen från dubblettregeln (C4).
 */
export type ChatKind = 'group' | 'gm' | 'ask_gm' | 'combat';

export interface ChatPlayer {
  playerId: string;
  /** Vampyrens namn. */
  name: string;
}

export interface ChatChannelSummary {
  channelId: string;
  kind: ChatKind;
  /** Spelarna i chatten (GM är alltid med, C2). Sorterade på spelar-id. */
  members: ChatPlayer[];
  /** Chattens rubrik: satt titel, eller medlemmarnas namn. */
  title: string;
  /** Epoch ms. */
  createdAt: number;
  /** Epoch ms för senaste meddelandet, eller null om chatten är tom. */
  lastMessageAt: number | null;
  /** Olästa meddelanden från andra. */
  unread: number;
  /** Avslutad combat-chatt: kan läsas men inte skrivas i (C5). */
  closed: boolean;
  canWrite: boolean;
}

export interface ChatChannelsResponse {
  campaignId: string;
  /** Den inloggade: GM (läser och skriver i alla chattar) eller en spelare. */
  me: { role: CampaignRole; playerId: string | null };
  /** Alla spelare i kampanjen, att välja bland när man skapar en chatt. */
  players: ChatPlayer[];
  /** Senast aktiva först. */
  channels: ChatChannelSummary[];
}

export type ChatAuthor = { kind: 'player'; playerId: string; name: string } | { kind: 'gm' };

export interface ChatMessage {
  /** Växer med tiden; används som markör (`after`/`before`). */
  id: number;
  channelId: string;
  author: ChatAuthor;
  /** Den inloggade skrev det. */
  mine: boolean;
  body: string;
  /** Epoch ms. */
  at: number;
}

export interface ChatMessagesResponse {
  channelId: string;
  /** Äldst först. */
  messages: ChatMessage[];
  /** Det finns äldre meddelanden än de som skickades. */
  more: boolean;
}

export type ChatCreateResponse =
  | { ok: true; channel: ChatChannelSummary }
  /** C3: exakt samma grupp har redan en chatt. Klienten kan öppna den. */
  | { ok: false; reason: 'duplicate'; channelId: string };

export type ApiRequest =
  | { op: 'campaigns' }
  /** Ägaren är alltid den inloggade (P17). */
  | { op: 'characters' }
  /** Utan characterId = ny vampyr. */
  | { op: 'character_save'; characterId?: string; build: CharacterBuild }
  | { op: 'character_delete'; characterId: string }
  | { op: 'screen'; campaignId: string }
  | { op: 'status'; campaignId: string }
  | {
      op: 'submit';
      campaignId: string;
      /** Ronden klienten tror att den lämnar in för. Fel rond avvisas. */
      round: number;
      actions: SubmittedAction[];
      royalPrivilegesToSpend: number;
      /** Röster i rondens debatt (alternativ -> antal). Saknas = inga röster. */
      votes?: Record<string, number>;
      /**
       * Sabbat schemes (C2): förslag på fördelning av X+1 extra actions,
       * spelar-id -> antal. Gäller bara om alla Sabbat-spelare skickar samma.
       */
      sabbatScheme?: Record<string, number>;
    }
  | { op: 'unlock'; campaignId: string; round: number }
  | {
      op: 'gm_create_campaign';
      name: string;
      /** Antingen motorns demokampanj eller ett eget CreateGameInput (utan campaignId och seed). */
      demo?: boolean;
      input?: Omit<CreateGameInput, 'campaignId' | 'seed'>;
      deadlineHours?: number;
    }
  | {
      op: 'gm_assign';
      campaignId: string;
      email: string;
      role: CampaignRole;
      playerId?: string | null;
      displayName?: string;
    }
  | { op: 'lobby'; campaignId: string }
  /** Väljer en vampyr ur den egna backloggen; ersätter ett tidigare val (P23). */
  | { op: 'lobby_choose'; campaignId: string; characterId: string }
  | { op: 'lobby_leave'; campaignId: string }
  /** Bara plattformsadmin: ny kampanj i lobbyläge. */
  | { op: 'gm_create_lobby'; name: string; maxPlayers?: number }
  | {
      op: 'gm_assign_title';
      campaignId: string;
      email: string;
      /** null tar bort titeln och spelarens val (spelaren är inte med). */
      title: Title | null;
      /** Krävs för Archbishop (Prince eller Baron). */
      disguise?: DisguiseTitle | null;
      displayName?: string;
    }
  | { op: 'gm_lobby'; campaignId: string }
  /** Sparar GM:s uppsättning (karta, startstäder, artefakter) i lobbyn (P27). */
  | { op: 'gm_setup_save'; campaignId: string; setup: CampaignSetupConfig }
  /** Medlem utan titel, så att titeln kan slumpas (P28). */
  | { op: 'gm_add_player'; campaignId: string; email: string; displayName?: string }
  /** Slumpar titlar mellan alla spelare i kampanjen (P28). Antalen måste summera till antalet spelare. */
  | { op: 'gm_randomize_titles'; campaignId: string; counts: Partial<Record<Title, number>> }
  | {
      op: 'gm_start_campaign';
      campaignId: string;
      /** Standard british_isles. Ignoreras när placements saknas (då gäller den sparade uppsättningen). */
      map?: CampaignMapKey;
      /** Startstad per spelarens e-post (K13). Saknas = den sparade uppsättningen (P29). */
      placements?: Record<string, string>;
      deadlineHours?: number;
    }
  | { op: 'gm_status'; campaignId: string }
  | { op: 'gm_resolve'; campaignId: string; deadlineHours?: number }
  /** Bara GM: hela förra rondens log (B3: full log är GM-only). */
  | { op: 'gm_events'; campaignId: string; round?: number }
  | { op: 'admin_create_user'; email: string; password: string; displayName?: string }
  /** Chattarna den inloggade ser: spelare sina egna, GM alla (C2). */
  | { op: 'chat_channels'; campaignId: string }
  /**
   * Meddelanden i en chatt. Utan markör: de senaste. `after`: nyare än det id:t.
   * `before`: äldre än det id:t. Markerar det hämtade som läst.
   */
  | { op: 'chat_messages'; campaignId: string; channelId: string; after?: number; before?: number }
  | { op: 'chat_send'; campaignId: string; channelId: string; body: string }
  /**
   * Ny chatt. Spelare: minst en annan spelare, själv räknas alltid med (C1).
   * GM: minst en spelare. Samma grupp som en befintlig chatt nekas (C3).
   */
  | { op: 'chat_create'; campaignId: string; playerIds: string[]; title?: string }
  /** Bara GM: öppnar en combat-chatt (skapas alltid, C4). Kroken för stridsflödet. */
  | { op: 'gm_chat_combat_open'; campaignId: string; playerIds: string[]; title?: string }
  /** Bara GM: avslutar en combat-chatt (läsbar, men ingen kan skriva, C5). */
  | { op: 'gm_chat_combat_close'; campaignId: string; channelId: string };

export type ApiOp = ApiRequest['op'];

export interface ApiResponses {
  campaigns: CampaignSummary[];
  characters: CharactersResponse;
  character_save: CharacterSaveResponse;
  character_delete: CharactersResponse;
  screen: ScreenResponse;
  status: StatusResponse;
  submit: SubmitResponse;
  unlock: { ok: true };
  gm_create_campaign: { campaignId: string; players: { playerId: string; name: string }[] };
  gm_assign: { ok: true };
  lobby: LobbyResponse;
  lobby_choose: LobbyResponse;
  lobby_leave: LobbyResponse;
  gm_create_lobby: { campaignId: string };
  gm_assign_title: { ok: true };
  gm_lobby: GmLobbyResponse;
  gm_setup_save: GmLobbyResponse;
  gm_add_player: GmLobbyResponse;
  gm_randomize_titles: GmLobbyResponse;
  gm_start_campaign: { campaignId: string; players: { playerId: string; name: string; email: string | null }[] };
  gm_status: GmStatusResponse;
  gm_resolve: GmResolveResponse;
  gm_events: { round: number; events: RoundEvent[] };
  admin_create_user: { userId: string };
  chat_channels: ChatChannelsResponse;
  chat_messages: ChatMessagesResponse;
  chat_send: { message: ChatMessage };
  chat_create: ChatCreateResponse;
  gm_chat_combat_open: { channel: ChatChannelSummary };
  gm_chat_combat_close: { ok: true };
}

export type ApiErrorCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'bad_request'
  | 'conflict'
  | 'internal';

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string };
}
