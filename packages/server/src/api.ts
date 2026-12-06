/**
 * Spelserverns API: det som skickas mellan klienten och edge-funktionen `game`.
 * Bara typer, så att webben kan importera dem utan att dra in serverkod.
 *
 * Alla anrop är `POST /functions/v1/game` med `{ op, ... }` och användarens JWT.
 * Svar: 200 med operationens svar, eller 4xx/5xx med `{ error: { code, message } }`.
 */
import type {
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
}

export type CampaignStage = 'lobby' | 'game';

/** Spelarens inlämnade lista, som motorn sparade den. */
export interface SavedSubmission {
  actions: SubmittedAction[];
  royalPrivilegesToSpend: number;
  /** Röster i rondens debatt i Vampiric Society (alternativ -> antal). */
  votes: Record<string, number>;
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
}

export type CampaignMapKey = 'british_isles' | 'test';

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
  | {
      op: 'gm_start_campaign';
      campaignId: string;
      /** Standard british_isles. */
      map?: CampaignMapKey;
      /** Startstad per spelarens e-post (K13). */
      placements: Record<string, string>;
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
  | { op: 'admin_create_user'; email: string; password: string; displayName?: string };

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
