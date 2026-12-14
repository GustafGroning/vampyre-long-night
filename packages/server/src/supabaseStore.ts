/**
 * Store mot Supabase: varje metod är ett anrop till en RPC-funktion i
 * `supabase/migrations/` (game_server, character_backlogs), med service role-nyckeln.
 * Bara `fetch`, inga beroenden, så samma kod körs i Deno (edge function) och Node.
 */
import type { CampaignLobby, CharacterBacklog, GameState, RoundEvent, Submission } from '@vampyre/engine';
import type { CampaignRole, CampaignRoundInfo, CampaignSummary, RoundReview, RoundSettings } from './api.js';
import type {
  AuthAdmin,
  CampaignMember,
  ChatCreateArgs,
  ChatPostArgs,
  StoredChatChannel,
  StoredChatMessage,
  CommitArgs,
  LoadedGame,
  Membership,
  StartCampaignArgs,
  Store,
  StoredBacklog,
  StoredLobby,
} from './store.js';

export interface SupabaseConfig {
  url: string;
  serviceRoleKey: string;
  fetch?: typeof fetch;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Användarens privata Realtime-kanal (policyn i 20261202150000_game_chat.sql). */
export const inboxTopic = (userId: string) => `inbox:${userId}`;

export class SupabaseError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export class SupabaseStore implements Store, AuthAdmin {
  private readonly fetch: typeof fetch;

  constructor(private readonly cfg: SupabaseConfig) {
    this.fetch = cfg.fetch ?? fetch;
  }

  private headers(): Record<string, string> {
    return {
      apikey: this.cfg.serviceRoleKey,
      Authorization: `Bearer ${this.cfg.serviceRoleKey}`,
      'Content-Type': 'application/json',
    };
  }

  async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const res = await this.fetch(`${this.cfg.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(args),
    });
    const text = await res.text();
    if (!res.ok) throw new SupabaseError(res.status, `${name}: ${text}`);
    return (text ? JSON.parse(text) : null) as T;
  }

  userCampaigns(userId: string): Promise<CampaignSummary[]> {
    return this.rpc('game_user_campaigns', { _user: userId });
  }

  membership(campaignId: string, userId: string): Promise<Membership | null> {
    return this.rpc('game_membership', { _campaign: campaignId, _user: userId });
  }

  isPlatformAdmin(userId: string): Promise<boolean> {
    return this.rpc('game_is_platform_admin', { _user: userId });
  }

  userIdByEmail(email: string): Promise<string | null> {
    return this.rpc('game_user_id_by_email', { _email: email });
  }

  load(campaignId: string): Promise<LoadedGame | null> {
    return this.rpc('game_load', { _campaign: campaignId });
  }

  assignedPlayers(campaignId: string): Promise<string[]> {
    return this.rpc('game_assigned_players', { _campaign: campaignId });
  }

  roundEvents(campaignId: string, round: number): Promise<RoundEvent[] | null> {
    return this.rpc('game_round_events_get', { _campaign: campaignId, _round: round });
  }

  listSubmissions(campaignId: string, round: number): Promise<Record<string, Submission>> {
    return this.rpc('game_list_submissions', { _campaign: campaignId, _round: round });
  }

  saveSubmission(campaignId: string, round: number, playerId: string, submission: Submission): Promise<boolean> {
    return this.rpc('game_save_submission', { _campaign: campaignId, _round: round, _player: playerId, _submission: submission });
  }

  closeRound(campaignId: string, round: number): Promise<boolean> {
    return this.rpc('game_close_round', { _campaign: campaignId, _round: round });
  }

  reopenRound(campaignId: string, round: number): Promise<boolean> {
    return this.rpc('game_reopen_round', { _campaign: campaignId, _round: round });
  }

  commitRound(a: CommitArgs): Promise<boolean> {
    return this.rpc('game_commit_round', {
      _campaign: a.campaignId,
      _expected_version: a.expectedVersion,
      _round: a.round,
      _outcome: a.outcome,
      _state: a.state,
      _events: a.events,
      _resolution: a.resolution,
      _next_round: a.next?.round ?? null,
      _next_seed: a.next?.seed ?? null,
      _next_deadline_ms: a.next?.deadline ?? null,
    });
  }

  async createCampaign(a: {
    campaignId: string;
    name: string;
    createdBy: string;
    state: GameState;
    seed: string;
    deadline: number;
  }): Promise<void> {
    await this.rpc('game_create_campaign', {
      _id: a.campaignId,
      _name: a.name,
      _created_by: a.createdBy,
      _state: a.state,
      _seed: a.seed,
      _deadline_ms: a.deadline,
    });
  }

  async assignMember(a: {
    campaignId: string;
    userId: string;
    role: CampaignRole;
    playerId: string | null;
    displayName: string | null;
  }): Promise<void> {
    await this.rpc('game_assign_member', {
      _campaign: a.campaignId,
      _user: a.userId,
      _role: a.role,
      _player: a.playerId,
      _display_name: a.displayName,
    });
  }

  getBacklog(userId: string): Promise<StoredBacklog | null> {
    return this.rpc('game_backlog_get', { _user: userId });
  }

  saveBacklog(userId: string, backlog: CharacterBacklog, expectedRevision: number): Promise<boolean> {
    return this.rpc('game_backlog_save', { _user: userId, _backlog: backlog, _expected_revision: expectedRevision });
  }

  async createLobby(a: { campaignId: string; name: string; createdBy: string; lobby: CampaignLobby }): Promise<void> {
    await this.rpc('game_create_lobby', { _id: a.campaignId, _name: a.name, _created_by: a.createdBy, _lobby: a.lobby });
  }

  getLobby(campaignId: string): Promise<StoredLobby | null> {
    return this.rpc('game_lobby_get', { _campaign: campaignId });
  }

  saveLobby(campaignId: string, lobby: CampaignLobby, expectedRevision: number): Promise<boolean> {
    return this.rpc('game_lobby_save', { _campaign: campaignId, _lobby: lobby, _expected_revision: expectedRevision });
  }

  startCampaign(a: StartCampaignArgs): Promise<boolean> {
    return this.rpc('game_start_campaign', {
      _campaign: a.campaignId,
      _expected_revision: a.expectedRevision,
      _state: a.state,
      _seed: a.seed,
      _deadline_ms: a.deadline,
      _players: a.players,
    });
  }

  members(campaignId: string): Promise<CampaignMember[]> {
    return this.rpc('game_campaign_members', { _campaign: campaignId });
  }

  // Chattar (20261202150000_game_chat.sql)

  chatChannels(campaignId: string, userId: string): Promise<StoredChatChannel[]> {
    return this.rpc('game_chat_channels_list', { _campaign: campaignId, _user: userId });
  }

  async chatChannel(campaignId: string, channelId: string): Promise<StoredChatChannel | null> {
    // Ett id som inte är ett uuid finns inte (och skulle ge ett typfel i Postgres).
    if (!UUID.test(channelId)) return null;
    return this.rpc('game_chat_channel_get', { _campaign: campaignId, _channel: channelId });
  }

  chatCreate(a: ChatCreateArgs): Promise<{ created: true } | { created: false; existingId: string }> {
    return this.rpc('game_chat_create', {
      _id: a.id,
      _campaign: a.campaignId,
      _kind: a.kind,
      _members: a.members,
      _title: a.title,
      _created_by: a.createdBy,
      _at_ms: a.at,
      _combat_id: a.combatId ?? null,
    });
  }

  async chatEnsureAskGm(campaignId: string, playerIds: string[], at: number): Promise<void> {
    await this.rpc('game_chat_ensure_ask_gm', { _campaign: campaignId, _players: playerIds, _at_ms: at });
  }

  chatMessages(channelId: string, q: { after?: number; before?: number; limit: number }): Promise<StoredChatMessage[]> {
    return this.rpc('game_chat_messages_list', {
      _channel: channelId,
      _after: q.after ?? null,
      _before: q.before ?? null,
      _limit: q.limit,
    });
  }

  chatPost(a: ChatPostArgs): Promise<StoredChatMessage | null> {
    return this.rpc('game_chat_post', {
      _channel: a.channelId,
      _author_user: a.authorUser,
      _author_player: a.authorPlayer,
      _author_name: a.authorName,
      _body: a.body,
      _at_ms: a.at,
    });
  }

  async chatMarkRead(channelId: string, userId: string, messageId: number): Promise<void> {
    await this.rpc('game_chat_mark_read', { _channel: channelId, _user: userId, _message: messageId });
  }

  chatClose(channelId: string, at: number): Promise<boolean> {
    return this.rpc('game_chat_close', { _channel: channelId, _at_ms: at });
  }

  /**
   * Ringklockan (C8): en Broadcast per användare till den privata kanalen
   * `inbox:<userId>` via Realtimes REST-API. Bara kampanj och chatt, aldrig text.
   */
  async notify(userIds: string[], payload: { campaignId: string; channelId: string }): Promise<void> {
    if (userIds.length === 0) return;
    const res = await this.fetch(`${this.cfg.url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        messages: userIds.map((u) => ({ topic: inboxTopic(u), event: 'chat', payload, private: true })),
      }),
    });
    if (!res.ok) throw new SupabaseError(res.status, `broadcast: ${await res.text()}`);
  }

  saveReview(campaignId: string, round: number, review: RoundReview): Promise<boolean> {
    return this.rpc('game_round_review_save', { _campaign: campaignId, _round: round, _review: review });
  }

  reopenRoundUntil(campaignId: string, round: number, deadline: number): Promise<boolean> {
    return this.rpc('game_reopen_round_until', { _campaign: campaignId, _round: round, _deadline_ms: deadline });
  }

  saveState(campaignId: string, expectedVersion: number, state: GameState): Promise<boolean> {
    return this.rpc('game_save_state', { _campaign: campaignId, _expected_version: expectedVersion, _state: state });
  }

  removeMember(campaignId: string, userId: string): Promise<boolean> {
    return this.rpc('game_remove_member', { _campaign: campaignId, _user: userId });
  }

  // Inbjudningslänkar (20261213120000_campaign_invites.sql)

  inviteToken(campaignId: string): Promise<string | null> {
    return this.rpc('game_invite_get', { _campaign: campaignId });
  }

  async setInviteToken(campaignId: string, token: string | null, createdBy: string): Promise<void> {
    await this.rpc('game_invite_set', { _campaign: campaignId, _token: token, _by: createdBy });
  }

  inviteCampaign(token: string): Promise<{ campaignId: string; name: string } | null> {
    return this.rpc('game_invite_lookup', { _token: token });
  }

  deleteLobby(campaignId: string): Promise<boolean> {
    return this.rpc('game_delete_lobby', { _campaign: campaignId });
  }

  roundSettings(campaignId: string): Promise<RoundSettings | null> {
    return this.rpc('game_round_settings', { _campaign: campaignId });
  }

  saveRoundSettings(campaignId: string, s: RoundSettings): Promise<boolean> {
    return this.rpc('game_round_settings_save', { _campaign: campaignId, _auto_resolve: s.autoResolve, _round_hours: s.roundHours });
  }

  dueRounds(now: number): Promise<string[]> {
    return this.rpc('game_due_rounds', { _now_ms: Math.floor(now) });
  }

  userRounds(userId: string): Promise<Record<string, CampaignRoundInfo>> {
    return this.rpc('game_user_rounds', { _user: userId });
  }

  /** Supabase Auth admin-API. `email_confirm` = inget mejl behövs (P3). */
  async createUser(email: string, password: string, displayName?: string): Promise<string> {
    const res = await this.fetch(`${this.cfg.url}/auth/v1/admin/users`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        email,
        password,
        email_confirm: true,
        ...(displayName ? { user_metadata: { name: displayName } } : {}),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; msg?: string; message?: string };
    if (!res.ok || !body.id) throw new SupabaseError(res.status, body.msg ?? body.message ?? 'Could not create the user');
    return body.id;
  }

  /** Användaren bakom en JWT, eller null om token är ogiltig. */
  async userFromToken(jwt: string): Promise<string | null> {
    const res = await this.fetch(`${this.cfg.url}/auth/v1/user`, {
      headers: { apikey: this.cfg.serviceRoleKey, Authorization: `Bearer ${jwt}` },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { id?: string };
    return body.id ?? null;
  }
}
