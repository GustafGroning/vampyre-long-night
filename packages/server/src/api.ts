/**
 * Spelserverns API: det som skickas mellan klienten och edge-funktionen `game`.
 * Bara typer, så att webben kan importera dem utan att dra in serverkod.
 *
 * Alla anrop är `POST /functions/v1/game` med `{ op, ... }` och användarens JWT.
 * Svar: 200 med operationens svar, eller 4xx/5xx med `{ error: { code, message } }`.
 */
import type {
  CampaignSetupConfig,
  MapTemplate,
  DebateEffectSpec,
  GmAdjustment,
  GmCitySummary,
  GmCombatSummary,
  GmPlayerSummary,
  RoundRundown,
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
  /** Aktuell rond för en startad kampanj (S-f, S-g). Saknas i lobbyn. */
  round?: CampaignRoundInfo;
}

/** Startsidans rad om rondens läge (RT6). Bara användarens egen lista. */
export interface CampaignRoundInfo {
  round: number;
  maxRounds: number;
  phase: string;
  status: RoundStatus;
  /** Epoch ms. */
  deadline: number;
  /** Ronden löses automatiskt vid deadline (RT2). */
  autoResolve: boolean;
  submitted: boolean;
  locked: boolean;
}

/** Kampanjens rondinställningar (RT2). */
export interface RoundSettings {
  /** Ronden löses automatiskt vid deadline eller när alla låst, utan GM:s godkännande. */
  autoResolve: boolean;
  /** Längden på nästa rond i timmar (1–1440). */
  roundHours: number;
}

/** Svar från `round_tick` (RT4): bara antal, inget om kampanjerna. */
export interface RoundTickResponse {
  checked: number;
  resolved: number;
  /** Stängda men inte lösta (rättelser som inte går ihop, paus för strid eller fel). */
  held: number;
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
  /** `autoResolve`: ronden löses automatiskt vid deadline (RT2). */
  window: { status: RoundStatus; deadline: number; autoResolve?: boolean };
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
  /** Epoch ms. GM kan flytta den när ronden öppnas igen (G6). */
  deadline: number;
  /** Ronden löses automatiskt vid deadline (RT2). */
  autoResolve: boolean;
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

/** En karta GM kan börja från: uppsättningen i en annan kampanj där hen är GM (P31). */
export interface GmMapSource {
  campaignId: string;
  campaignName: string;
  map: MapTemplate;
}

export interface GmMapSourcesResponse {
  maps: GmMapSource[];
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

// ---------------------------------------------------------------------------
// GM-vyn (docs/ui/gm-view-plan.md, G1–G12)

/** GM:s strykningar (entry-id `player-1#0`) och rättelser medan ronden granskas (G2–G4). */
export interface RoundReview {
  struck: string[];
  adjustments: GmAdjustment[];
}

export interface GmMemberRow {
  userId: string;
  email: string | null;
  displayName: string | null;
  role: CampaignRole;
  playerId: string | null;
}

export interface GmPlayerRow extends GmPlayerSummary {
  /** Användaren som spelar vampyren, eller null om ingen (t.ex. sparkad). */
  member: { userId: string; email: string | null; displayName: string | null } | null;
  submitted: boolean;
  locked: boolean;
}

export interface GmOverviewResponse {
  campaignId: string;
  round: number;
  maxRounds: number;
  phase: string;
  window: { status: RoundStatus; deadline: number };
  players: GmPlayerRow[];
  cities: GmCitySummary[];
  combats: GmCombatSummary[];
  /** Alla medlemmar, även GM och de utan vampyr. */
  members: GmMemberRow[];
  review: RoundReview | null;
}

export interface GmInterrupt {
  id: string;
  kind: string;
  entryId: string;
  text: string;
}

/** Förhandsvisning av ronden med GM:s strykningar och rättelser (G2). Ingenting sparas. */
export interface GmPreviewResponse {
  round: number;
  windowStatus: RoundStatus;
  outcome: 'completed' | 'suspended';
  rundown: RoundRundown;
  before: GmPlayerSummary[];
  /** Efter upplösning och rättelser. Vid paus: som före. */
  after: GmPlayerSummary[];
  citiesBefore: GmCitySummary[];
  citiesAfter: GmCitySummary[];
  /** Det som pausar upplösningen (strid, M11). */
  interrupts: GmInterrupt[];
  combats: GmCombatSummary[];
  review: RoundReview;
  /** Rättelser som inte går att lägga på (t.ex. efter en ny strykning). Godkännande nekas tills de är fixade. */
  reviewErrors: string[];
}

export interface GmDebateOptionSummary {
  id: string;
  name: string;
  text: string;
  innerCircleVp: boolean;
  /** Läsbara effektrader (describeOption). */
  effectLines: string[];
}

export interface GmDebateSummary {
  key: string;
  title: string;
  text: string;
  fromRulebook: boolean;
  /** Skriven av GM (inte ur biblioteket). */
  custom: boolean;
  options: GmDebateOptionSummary[];
}

export interface GmSocietyResponse {
  round: number;
  maxRounds: number;
  windowStatus: RoundStatus;
  /** Rondens debatt, med röster hittills ur de inlämnade listorna (oklampade). */
  current:
    | (GmDebateSummary & {
        round: number;
        totals: Record<string, number>;
        votes: { playerId: string; name: string; votes: Record<string, number> }[];
      })
    | null;
  schedule: (GmDebateSummary & { round: number })[];
  library: GmDebateSummary[];
  past: { round: number; title: string; winner: string | null; totals: { name: string; votes: number }[] }[];
  /** Aktioner som en kostnadseffekt kan gälla. */
  actions: { id: string; name: string }[];
}

/** En debatt som GM skrivit. Servern sätter nyckel och alternativens id. */
export interface GmDebateInput {
  title: string;
  text: string;
  options: { name: string; text: string; innerCircleVp: boolean; effects: DebateEffectSpec[] }[];
}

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
  /** Kartorna i GM:s andra kampanjer med sparad uppsättning, att återanvända (P31). */
  | { op: 'gm_map_sources'; campaignId: string }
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
  | { op: 'gm_overview'; campaignId: string }
  /** open → closed: ronden granskas, inga fler inlämningar (G2). */
  | { op: 'gm_close_round'; campaignId: string }
  /** closed → open. Ny deadline om deadlineHours anges, annars den gamla (G6). */
  | { op: 'gm_reopen_round'; campaignId: string; deadlineHours?: number }
  | { op: 'gm_preview'; campaignId: string }
  | { op: 'gm_review_save'; campaignId: string; review: RoundReview }
  /** Löser den granskade ronden med GM:s strykningar och rättelser och öppnar nästa (G2). */
  | { op: 'gm_approve'; campaignId: string; deadlineHours?: number }
  | { op: 'gm_rundown'; campaignId: string; round: number }
  | { op: 'gm_society'; campaignId: string }
  /** En mall ur biblioteket (templateKey), en egen debatt (debate), eller ingen (båda saknas: tas bort ur schemat). */
  | { op: 'gm_schedule_debate'; campaignId: string; round: number; templateKey?: string; debate?: GmDebateInput }
  /** Sparkar en spelare (G11). */
  | { op: 'gm_kick'; campaignId: string; userId: string }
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
  /**
   * Löser ronder som är redo (deadline passerad eller alla låsta) i kampanjer med
   * automatisk upplösning (RT4). Kräver ingen inloggning: gör bara det som ändå ska ske.
   * Anropas av pg_cron varje minut (supabase/cron/round_tick.sql).
   */
  | { op: 'round_tick' }
  /** Bara GM: läser rondinställningarna, eller ändrar dem om fälten finns (RT2). */
  | { op: 'gm_round_settings'; campaignId: string; autoResolve?: boolean; roundHours?: number }
  /** Bara GM: öppnar en combat-chatt (skapas alltid, C4). Kroken för stridsflödet. */
  | { op: 'gm_chat_combat_open'; campaignId: string; playerIds: string[]; title?: string }
  /** Bara GM: avslutar en combat-chatt (läsbar, men ingen kan skriva, C5). */
  | { op: 'gm_chat_combat_close'; campaignId: string; channelId: string }
  // Kampanjer utan admin och inbjudningslänkar (P32–P37)
  /** Gör en medlem till GM eller tar bort GM-rollen (P34). */
  | { op: 'gm_set_role'; campaignId: string; userId: string; role: CampaignRole }
  /** Kampanjens inbjudningslänk (token), eller null (P35). */
  | { op: 'gm_invite'; campaignId: string }
  /** Ny länk; den gamla slutar gälla. */
  | { op: 'gm_invite_reset'; campaignId: string }
  | { op: 'gm_invite_revoke'; campaignId: string }
  /** Tar bort en kampanj som inte startat (P37). */
  | { op: 'gm_delete_lobby'; campaignId: string }
  /** Vad länken leder till, innan man går med (P36). */
  | { op: 'invite_info'; token: string }
  | { op: 'invite_join'; token: string };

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
  gm_map_sources: GmMapSourcesResponse;
  gm_add_player: GmLobbyResponse;
  gm_randomize_titles: GmLobbyResponse;
  gm_start_campaign: { campaignId: string; players: { playerId: string; name: string; email: string | null }[] };
  gm_status: GmStatusResponse;
  gm_resolve: GmResolveResponse;
  gm_events: { round: number; events: RoundEvent[] };
  gm_overview: GmOverviewResponse;
  gm_close_round: { ok: true };
  gm_reopen_round: { ok: true; deadline: number };
  gm_preview: GmPreviewResponse;
  gm_review_save: GmPreviewResponse;
  gm_approve: GmResolveResponse;
  gm_rundown: { round: number; rundown: RoundRundown };
  gm_society: GmSocietyResponse;
  gm_schedule_debate: { ok: true } | { ok: false; errors: string[] };
  gm_kick: { ok: true };
  admin_create_user: { userId: string };
  chat_channels: ChatChannelsResponse;
  chat_messages: ChatMessagesResponse;
  chat_send: { message: ChatMessage };
  chat_create: ChatCreateResponse;
  gm_chat_combat_open: { channel: ChatChannelSummary };
  gm_chat_combat_close: { ok: true };
  gm_set_role: { ok: true };
  gm_invite: GmInviteResponse;
  gm_invite_reset: GmInviteResponse;
  gm_invite_revoke: GmInviteResponse;
  gm_delete_lobby: { ok: true };
  invite_info: InviteInfoResponse;
  invite_join: { campaignId: string };
  round_tick: RoundTickResponse;
  gm_round_settings: RoundSettings;
}

/** Kampanjens inbjudningslänk (P35). Webben bygger adressen `?invite=<token>`. */
export interface GmInviteResponse {
  token: string | null;
}

/** Vad en inbjudningslänk leder till (P36). */
export interface InviteInfoResponse {
  campaignId: string;
  name: string;
  /** Användaren är redan med i kampanjen. */
  member: boolean;
  /** Varför man inte kan gå med (startad eller full), eller null. */
  closedReason: string | null;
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
