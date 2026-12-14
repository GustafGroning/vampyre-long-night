/**
 * Store i minnet, med samma semantik som RPC-funktionerna i Supabase-migrationen.
 * För tester och lokal utveckling. Allt kopieras in och ut som JSON, så att
 * anropare aldrig delar referenser med lagringen (som i en riktig databas).
 */
import type { CampaignLobby, CharacterBacklog, GameState, RoundEvent, RoundResolution, Submission } from '@vampyre/engine';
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
  StoredRound,
} from './store.js';

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

interface Campaign {
  id: string;
  name: string;
  createdAt: number;
  /** null = lobbyläge (status setup). */
  state: GameState | null;
  version: number;
  rounds: Map<number, StoredRound & { resolution: RoundResolution | null }>;
  submissions: Map<number, Map<string, Submission>>;
  events: Map<number, RoundEvent[]>;
  members: Map<string, Membership & { displayName: string | null }>;
  lobby: StoredLobby | null;
  /** Rondens inställningar (RT2). Nya spel: automatisk upplösning, 72 timmar. */
  settings: RoundSettings;
}

const DEFAULT_SETTINGS: RoundSettings = { autoResolve: true, roundHours: 72 };

export interface MemoryUser {
  id: string;
  email: string;
  password: string;
  platformAdmin: boolean;
}

export class MemoryStore implements Store, AuthAdmin {
  readonly campaigns = new Map<string, Campaign>();
  readonly users = new Map<string, MemoryUser>();
  readonly backlogs = new Map<string, StoredBacklog>();
  private seq = 0;

  addUser(email: string, opts: { platformAdmin?: boolean; password?: string; id?: string } = {}): string {
    const id = opts.id ?? `user-${++this.seq}`;
    this.users.set(id, { id, email, password: opts.password ?? 'password', platformAdmin: opts.platformAdmin ?? false });
    return id;
  }

  async createUser(email: string, password: string): Promise<string> {
    if (this.userIdByEmailSync(email)) throw new Error('The email address already exists');
    return this.addUser(email, { password });
  }

  private userIdByEmailSync(email: string): string | null {
    const e = email.trim().toLowerCase();
    for (const u of this.users.values()) if (u.email.toLowerCase() === e) return u.id;
    return null;
  }

  private campaign(id: string): Campaign | undefined {
    return this.campaigns.get(id);
  }

  async userCampaigns(userId: string): Promise<CampaignSummary[]> {
    const out: CampaignSummary[] = [];
    for (const c of [...this.campaigns.values()].sort((a, b) => a.createdAt - b.createdAt)) {
      const m = c.members.get(userId);
      if (m) {
        out.push({ campaignId: c.id, name: c.name, role: m.role, playerId: m.playerId, stage: c.state ? 'game' : 'lobby' });
      }
    }
    return out;
  }

  async membership(campaignId: string, userId: string): Promise<Membership | null> {
    const m = this.campaign(campaignId)?.members.get(userId);
    return m ? { role: m.role, playerId: m.playerId } : null;
  }

  async isPlatformAdmin(userId: string): Promise<boolean> {
    return this.users.get(userId)?.platformAdmin === true;
  }

  async userIdByEmail(email: string): Promise<string | null> {
    return this.userIdByEmailSync(email);
  }

  async load(campaignId: string): Promise<LoadedGame | null> {
    const c = this.campaign(campaignId);
    if (!c?.state) return null;
    const state = c.state;
    const latest = Math.max(...c.rounds.keys());
    const r = c.rounds.get(latest)!;
    const prev = [...c.events.keys()].filter((n) => n < state.round).sort((a, b) => b - a)[0];
    return copy({
      state: c.state,
      version: c.version,
      round: { round: r.round, seed: r.seed, deadline: r.deadline, status: r.status, review: r.review ?? null },
      previousEvents: prev === undefined ? [] : c.events.get(prev)!,
    });
  }

  async assignedPlayers(campaignId: string): Promise<string[]> {
    const c = this.campaign(campaignId);
    if (!c) return [];
    return [...c.members.values()].flatMap((m) => (m.playerId ? [m.playerId] : [])).sort();
  }

  async roundEvents(campaignId: string, round: number): Promise<RoundEvent[] | null> {
    const e = this.campaign(campaignId)?.events.get(round);
    return e ? copy(e) : null;
  }

  async listSubmissions(campaignId: string, round: number): Promise<Record<string, Submission>> {
    const subs = this.campaign(campaignId)?.submissions.get(round);
    return subs ? copy(Object.fromEntries(subs)) : {};
  }

  async saveSubmission(campaignId: string, round: number, playerId: string, submission: Submission): Promise<boolean> {
    const c = this.campaign(campaignId);
    if (c?.rounds.get(round)?.status !== 'open') return false;
    if (!c.submissions.has(round)) c.submissions.set(round, new Map());
    c.submissions.get(round)!.set(playerId, copy(submission));
    return true;
  }

  async closeRound(campaignId: string, round: number): Promise<boolean> {
    const r = this.campaign(campaignId)?.rounds.get(round);
    if (r?.status !== 'open') return false;
    r.status = 'closed';
    return true;
  }

  async reopenRound(campaignId: string, round: number): Promise<boolean> {
    const r = this.campaign(campaignId)?.rounds.get(round);
    if (r?.status !== 'closed') return false;
    r.status = 'open';
    return true;
  }

  async commitRound(a: CommitArgs): Promise<boolean> {
    const c = this.campaign(a.campaignId);
    const r = c?.rounds.get(a.round);
    if (!c || !r) return false;
    if (a.outcome === 'suspended') {
      if (r.status !== 'closed') return false;
      r.status = 'suspended';
      r.resolution = copy(a.resolution);
      return true;
    }
    if (c.version !== a.expectedVersion) return false;
    if (r.status !== 'closed' && r.status !== 'suspended') throw new Error(`round ${a.round} is not closed`);
    if (!a.state) throw new Error('state is missing');
    c.state = copy(a.state);
    c.version += 1;
    r.status = 'resolved';
    r.resolution = null;
    c.events.set(a.round, copy(a.events));
    if (a.next) c.rounds.set(a.next.round, { ...a.next, status: 'open', resolution: null });
    return true;
  }

  async createCampaign(a: {
    campaignId: string;
    name: string;
    createdBy: string;
    state: GameState;
    seed: string;
    deadline: number;
  }): Promise<void> {
    const c: Campaign = {
      id: a.campaignId,
      name: a.name,
      createdAt: ++this.seq,
      state: copy(a.state),
      version: 1,
      rounds: new Map([[a.state.round, { round: a.state.round, seed: a.seed, deadline: a.deadline, status: 'open', resolution: null }]]),
      submissions: new Map(),
      events: new Map(),
      members: new Map([[a.createdBy, { role: 'gm', playerId: null, displayName: null }]]),
      lobby: null,
      settings: { ...DEFAULT_SETTINGS },
    };
    this.campaigns.set(a.campaignId, c);
  }

  async assignMember(a: {
    campaignId: string;
    userId: string;
    role: CampaignRole;
    playerId: string | null;
    displayName: string | null;
  }): Promise<void> {
    const c = this.campaign(a.campaignId);
    if (!c) throw new Error('unknown campaign');
    if (a.playerId) for (const [uid, m] of c.members) if (uid !== a.userId && m.playerId === a.playerId) m.playerId = null;
    const prev = c.members.get(a.userId);
    c.members.set(a.userId, { role: a.role, playerId: a.playerId, displayName: a.displayName ?? prev?.displayName ?? null });
  }

  async getBacklog(userId: string): Promise<StoredBacklog | null> {
    const b = this.backlogs.get(userId);
    return b ? copy(b) : null;
  }

  async saveBacklog(userId: string, backlog: CharacterBacklog, expectedRevision: number): Promise<boolean> {
    const cur = this.backlogs.get(userId);
    if (expectedRevision === 0) {
      if (cur) return false;
      this.backlogs.set(userId, { backlog: copy(backlog), revision: 1 });
      return true;
    }
    if (cur?.revision !== expectedRevision) return false;
    this.backlogs.set(userId, { backlog: copy(backlog), revision: cur.revision + 1 });
    return true;
  }

  async createLobby(a: { campaignId: string; name: string; createdBy: string; lobby: CampaignLobby }): Promise<void> {
    this.campaigns.set(a.campaignId, {
      id: a.campaignId,
      name: a.name,
      createdAt: ++this.seq,
      state: null,
      version: 1,
      rounds: new Map(),
      submissions: new Map(),
      events: new Map(),
      members: new Map([[a.createdBy, { role: 'gm', playerId: null, displayName: null }]]),
      lobby: { lobby: copy(a.lobby), revision: 1, started: false },
      settings: { ...DEFAULT_SETTINGS },
    });
  }

  async getLobby(campaignId: string): Promise<StoredLobby | null> {
    const l = this.campaign(campaignId)?.lobby;
    return l ? copy(l) : null;
  }

  async saveLobby(campaignId: string, lobby: CampaignLobby, expectedRevision: number): Promise<boolean> {
    const l = this.campaign(campaignId)?.lobby;
    if (!l || l.started || l.revision !== expectedRevision) return false;
    l.lobby = copy(lobby);
    l.revision += 1;
    return true;
  }

  async startCampaign(a: StartCampaignArgs): Promise<boolean> {
    const c = this.campaign(a.campaignId);
    const l = c?.lobby;
    if (!c || !l || l.started || l.revision !== a.expectedRevision) return false;
    l.started = true;
    l.revision += 1;
    c.state = copy(a.state);
    c.rounds.set(a.state.round, { round: a.state.round, seed: a.seed, deadline: a.deadline, status: 'open', resolution: null });
    for (const [uid, m] of c.members) {
      const p = a.players[uid];
      if (p !== undefined) m.playerId = p;
    }
    return true;
  }

  async members(campaignId: string): Promise<CampaignMember[]> {
    const c = this.campaign(campaignId);
    if (!c) return [];
    return [...c.members].map(([userId, m]) => ({
      userId,
      email: this.users.get(userId)?.email ?? null,
      displayName: m.displayName,
      role: m.role,
      playerId: m.playerId,
    }));
  }

  // -------------------------------------------------------------------------
  // Chattar: samma semantik som game_chat_* i 20261202150000_game_chat.sql.

  readonly chats = new Map<string, Omit<StoredChatChannel, 'unread' | 'lastMessageAt'>>();
  readonly chatMessageRows: StoredChatMessage[] = [];
  /** `${channelId}|${userId}` -> senast lästa meddelande. */
  readonly chatReads = new Map<string, number>();
  private messageSeq = 0;

  private chatKey(members: string[]): string {
    return [...new Set(members)].sort().join(',');
  }

  private duplicateOf(campaignId: string, members: string[]): string | null {
    const key = this.chatKey(members);
    for (const ch of this.chats.values()) {
      if (ch.campaignId === campaignId && ch.kind !== 'combat' && this.chatKey(ch.members) === key) return ch.id;
    }
    return null;
  }

  private withStats(ch: Omit<StoredChatChannel, 'unread' | 'lastMessageAt'>, userId: string | null): StoredChatChannel {
    const msgs = this.chatMessageRows.filter((m) => m.channelId === ch.id);
    const read = userId ? (this.chatReads.get(`${ch.id}|${userId}`) ?? 0) : 0;
    return {
      ...copy(ch),
      lastMessageAt: msgs.length > 0 ? msgs[msgs.length - 1]!.at : null,
      unread: userId ? msgs.filter((m) => m.id > read && m.authorUser !== userId).length : 0,
    };
  }

  async chatChannels(campaignId: string, userId: string): Promise<StoredChatChannel[]> {
    return [...this.chats.values()].filter((c) => c.campaignId === campaignId).map((c) => this.withStats(c, userId));
  }

  async chatChannel(campaignId: string, channelId: string): Promise<StoredChatChannel | null> {
    const ch = this.chats.get(channelId);
    return ch && ch.campaignId === campaignId ? this.withStats(ch, null) : null;
  }

  async chatCreate(a: ChatCreateArgs): Promise<{ created: true } | { created: false; existingId: string }> {
    if (a.kind !== 'combat') {
      const existing = this.duplicateOf(a.campaignId, a.members);
      if (existing) return { created: false, existingId: existing };
    } else if (a.combatId) {
      for (const ch of this.chats.values()) {
        if (ch.campaignId === a.campaignId && ch.combatId === a.combatId) return { created: false, existingId: ch.id };
      }
    }
    this.chats.set(a.id, {
      id: a.id,
      campaignId: a.campaignId,
      kind: a.kind,
      members: [...new Set(a.members)].sort(),
      title: a.title,
      combatId: a.combatId ?? null,
      createdAt: a.at,
      closedAt: null,
    });
    return { created: true };
  }

  async chatEnsureAskGm(campaignId: string, playerIds: string[], at: number): Promise<void> {
    for (const p of playerIds) {
      if (this.duplicateOf(campaignId, [p])) continue;
      const id = `chat-${++this.seq}`;
      this.chats.set(id, { id, campaignId, kind: 'ask_gm', members: [p], title: null, combatId: null, createdAt: at, closedAt: null });
    }
  }

  async chatMessages(channelId: string, q: { after?: number; before?: number; limit: number }): Promise<StoredChatMessage[]> {
    const all = this.chatMessageRows.filter((m) => m.channelId === channelId);
    if (q.after !== undefined) return copy(all.filter((m) => m.id > q.after!).slice(0, q.limit));
    const older = q.before !== undefined ? all.filter((m) => m.id < q.before!) : all;
    return copy(older.slice(Math.max(0, older.length - q.limit)));
  }

  async chatPost(a: ChatPostArgs): Promise<StoredChatMessage | null> {
    const ch = this.chats.get(a.channelId);
    if (!ch || ch.closedAt !== null) return null;
    const row: StoredChatMessage = {
      id: ++this.messageSeq,
      channelId: a.channelId,
      authorUser: a.authorUser,
      authorPlayer: a.authorPlayer,
      authorName: a.authorName,
      body: a.body,
      at: a.at,
    };
    this.chatMessageRows.push(row);
    return copy(row);
  }

  async chatMarkRead(channelId: string, userId: string, messageId: number): Promise<void> {
    const k = `${channelId}|${userId}`;
    this.chatReads.set(k, Math.max(this.chatReads.get(k) ?? 0, messageId));
  }

  async chatClose(channelId: string, at: number): Promise<boolean> {
    const ch = this.chats.get(channelId);
    if (!ch || ch.closedAt !== null) return false;
    ch.closedAt = at;
    return true;
  }

  async saveReview(campaignId: string, round: number, review: RoundReview): Promise<boolean> {
    const r = this.campaign(campaignId)?.rounds.get(round);
    if (r?.status !== 'closed') return false;
    r.review = copy(review);
    return true;
  }

  async reopenRoundUntil(campaignId: string, round: number, deadline: number): Promise<boolean> {
    const r = this.campaign(campaignId)?.rounds.get(round);
    if (r?.status !== 'closed') return false;
    r.status = 'open';
    r.deadline = deadline;
    return true;
  }

  async saveState(campaignId: string, expectedVersion: number, state: GameState): Promise<boolean> {
    const c = this.campaign(campaignId);
    if (!c?.state || c.version !== expectedVersion) return false;
    c.state = copy(state);
    c.version += 1;
    return true;
  }

  async removeMember(campaignId: string, userId: string): Promise<boolean> {
    const c = this.campaign(campaignId);
    const m = c?.members.get(userId);
    if (!c || !m || m.role === 'gm') return false;
    c.members.delete(userId);
    return true;
  }

  // -------------------------------------------------------------------------
  // Inbjudningslänkar: samma semantik som game_invite_* i 20261213120000_campaign_invites.sql.

  /** Kampanj → token. */
  readonly invites = new Map<string, string>();

  async inviteToken(campaignId: string): Promise<string | null> {
    return this.invites.get(campaignId) ?? null;
  }

  async setInviteToken(campaignId: string, token: string | null): Promise<void> {
    if (!this.campaign(campaignId)) throw new Error('unknown campaign');
    if (token === null) {
      this.invites.delete(campaignId);
      return;
    }
    if (token.length < 32) throw new Error('token too short');
    for (const [cid, t] of this.invites) if (t === token && cid !== campaignId) throw new Error('duplicate token');
    this.invites.set(campaignId, token);
  }

  async inviteCampaign(token: string): Promise<{ campaignId: string; name: string } | null> {
    for (const [cid, t] of this.invites) {
      if (t !== token) continue;
      const c = this.campaign(cid);
      return c ? { campaignId: c.id, name: c.name } : null;
    }
    return null;
  }

  async deleteLobby(campaignId: string): Promise<boolean> {
    const c = this.campaign(campaignId);
    if (!c || c.state || !c.lobby || c.lobby.started) return false;
    this.campaigns.delete(campaignId);
    this.invites.delete(campaignId);
    return true;
  }

  async roundSettings(campaignId: string): Promise<RoundSettings | null> {
    const c = this.campaign(campaignId);
    return c?.state ? { ...c.settings } : null;
  }

  async saveRoundSettings(campaignId: string, settings: RoundSettings): Promise<boolean> {
    const c = this.campaign(campaignId);
    if (!c?.state) return false;
    if (!Number.isInteger(settings.roundHours) || settings.roundHours < 1 || settings.roundHours > 1440) {
      throw new Error('round_hours out of range');
    }
    c.settings = { ...settings };
    return true;
  }

  async dueRounds(now: number): Promise<string[]> {
    const due: { id: string; deadline: number }[] = [];
    for (const c of this.campaigns.values()) {
      const state = c.state;
      if (!state || !c.settings.autoResolve || state.phase !== 'submission') continue;
      const r = c.rounds.get(state.round);
      if (r?.status !== 'open') continue;
      const players = [...c.members.values()].flatMap((m) => (m.playerId ? [m.playerId] : []));
      const subs = c.submissions.get(r.round);
      const allLocked = players.length > 0 && players.every((p) => subs?.get(p)?.locked === true);
      if (r.deadline <= now || allLocked) due.push({ id: c.id, deadline: r.deadline });
    }
    return due.sort((a, b) => a.deadline - b.deadline || a.id.localeCompare(b.id)).map((d) => d.id);
  }

  async userRounds(userId: string): Promise<Record<string, CampaignRoundInfo>> {
    const out: Record<string, CampaignRoundInfo> = {};
    for (const c of this.campaigns.values()) {
      const m = c.members.get(userId);
      const state = c.state;
      if (!m || !state || c.rounds.size === 0) continue;
      const r = c.rounds.get(Math.max(...c.rounds.keys()))!;
      const sub = m.playerId ? c.submissions.get(r.round)?.get(m.playerId) : undefined;
      out[c.id] = {
        round: state.round,
        maxRounds: state.maxRounds,
        phase: state.phase,
        status: r.status,
        deadline: r.deadline,
        autoResolve: c.settings.autoResolve,
        submitted: sub !== undefined,
        locked: sub?.locked === true,
      };
    }
    return out;
  }
}
