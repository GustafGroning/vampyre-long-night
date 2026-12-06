/**
 * In-game chattar (plan: docs/backend/chat-plan.md, beslut C1–C14 i docs/decisions/chat.md).
 *
 * Servern avgör allt: vem som ser en chatt, vem som får skriva och vem som får
 * en ringning. Meddelanden lagras i game_chat_* (bara service_role, som P11).
 * Realtime används bara som ringklocka utan innehåll (`ServerContext.notify`).
 *
 * - En chatt har en mängd spelare. GM är med i alla chattar: läser och skriver (C2).
 * - Dubblettregeln (C3): två chattar med exakt samma spelare får inte finnas,
 *   utom combat-chattar (C4), som alltid skapas.
 * - "Ask the GM" (C6) skapas automatiskt för varje spelare: chatten med bara spelaren.
 */
import { sortedIds, type Combat, type Combatant, type GameState, type PlayerId } from '@vampyre/engine';
import type {
  ApiRequest,
  ApiResponses,
  ChatChannelSummary,
  ChatKind,
  ChatMessage,
  ChatPlayer,
} from './api.js';
import { ApiError } from './errors.js';
import type { ServerContext } from './handle.js';
import type { Membership, StoredChatChannel, StoredChatMessage } from './store.js';

/** Längsta meddelande (tecken). */
export const CHAT_MAX_BODY = 4000;
/** Längsta titel (tecken). */
export const CHAT_MAX_TITLE = 80;
/** Meddelanden per hämtning. */
export const CHAT_PAGE = 100;

const bad = (message: string) => new ApiError(400, 'bad_request', message);
const forbidden = (message: string) => new ApiError(403, 'forbidden', message);
const notFound = (message: string) => new ApiError(404, 'not_found', message);

/** Den som läser eller skriver: GM (alla chattar) eller en spelare (sina egna). */
interface Viewer {
  userId: string;
  gm: boolean;
  playerId: PlayerId | null;
}

interface ChatScope {
  campaignId: string;
  viewer: Viewer;
  state: GameState;
}

async function scope(ctx: ServerContext, campaignIdRaw: unknown): Promise<ChatScope> {
  if (!ctx.userId) throw new ApiError(401, 'unauthenticated', 'You are not signed in');
  if (typeof campaignIdRaw !== 'string' || campaignIdRaw.length === 0) throw bad('campaignId is missing');
  const campaignId = campaignIdRaw;
  const m: Membership | null = await ctx.store.membership(campaignId, ctx.userId);
  if (!m) throw notFound('The campaign does not exist');
  const game = await ctx.store.load(campaignId);
  if (!game) throw notFound('Chats open when the campaign has started');
  const gm = m.role === 'gm';
  let playerId: PlayerId | null = null;
  if (!gm) {
    if (!m.playerId || !game.state.players[m.playerId as PlayerId]) throw forbidden('You have no player in the campaign');
    playerId = m.playerId as PlayerId;
  }
  return { campaignId, viewer: { userId: ctx.userId, gm, playerId }, state: game.state };
}

const nameOf = (state: GameState, id: string): string => state.players[id as PlayerId]?.name ?? 'Unknown vampire';

function canSee(ch: StoredChatChannel, v: Viewer): boolean {
  return v.gm || (v.playerId !== null && ch.members.includes(v.playerId));
}

function titleOf(ch: StoredChatChannel, s: ChatScope): string {
  if (ch.title) return ch.title;
  const names = (ids: string[]) => ids.map((id) => nameOf(s.state, id)).join(', ');
  if (ch.kind === 'ask_gm') return s.viewer.gm ? `Ask the GM: ${names(ch.members)}` : 'Ask the GM';
  const others = ch.members.filter((id) => id !== s.viewer.playerId);
  const label = names(others.length > 0 ? others : ch.members);
  return ch.kind === 'combat' ? `Combat: ${names(ch.members)}` : label;
}

function summary(ch: StoredChatChannel, s: ChatScope): ChatChannelSummary {
  const closed = ch.closedAt !== null;
  return {
    channelId: ch.id,
    kind: ch.kind,
    members: ch.members.map((id) => ({ playerId: id, name: nameOf(s.state, id) })),
    title: titleOf(ch, s),
    createdAt: ch.createdAt,
    lastMessageAt: ch.lastMessageAt,
    unread: ch.unread,
    closed,
    canWrite: !closed && canSee(ch, s.viewer),
  };
}

function message(m: StoredChatMessage, v: Viewer): ChatMessage {
  return {
    id: m.id,
    channelId: m.channelId,
    author: m.authorPlayer ? { kind: 'player', playerId: m.authorPlayer, name: m.authorName ?? 'Unknown vampire' } : { kind: 'gm' },
    mine: m.authorUser === v.userId,
    body: m.body,
    at: m.at,
  };
}

async function visibleChannel(ctx: ServerContext, s: ChatScope, channelIdRaw: unknown): Promise<StoredChatChannel> {
  if (typeof channelIdRaw !== 'string' || channelIdRaw.length === 0) throw bad('channelId is missing');
  const ch = await ctx.store.chatChannel(s.campaignId, channelIdRaw);
  // Samma svar för "finns inte" och "inte med": avslöjar inte andras chattar.
  if (!ch || !canSee(ch, s.viewer)) throw notFound('The chat does not exist');
  return ch;
}

/** Spelar-id ur indata: kända spelare i kampanjen, unika och sorterade. */
function playerIds(v: unknown, state: GameState): string[] {
  if (!Array.isArray(v)) throw bad('playerIds must be a list');
  const known = new Set<string>(sortedIds(state.players));
  if (v.length > known.size + 1) throw bad('playerIds has too many players');
  const out = new Set<string>();
  for (const id of v) {
    if (typeof id !== 'string' || !known.has(id)) throw bad('Unknown player in the chat');
    out.add(id);
  }
  return [...out].sort();
}

function title(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw bad('title must be text');
  const t = v.trim();
  if (t.length > CHAT_MAX_TITLE) throw bad(`The title can have at most ${CHAT_MAX_TITLE} characters`);
  return t.length > 0 ? t : null;
}

function cursor(v: unknown, name: string): number | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw bad(`${name} must be an integer ≥ 0`);
  return v;
}

/**
 * Ringklockan (C8): säger bara "nytt i chatten" till spelarna i den, och till
 * GM för chattar som inte är spelarnas egna (gm, ask_gm, combat). Aldrig till
 * den som orsakade det. Fel här stoppar aldrig själva operationen.
 */
async function ring(ctx: ServerContext, campaignId: string, ch: StoredChatChannel, except: string): Promise<void> {
  if (!ctx.notify) return;
  try {
    const members = await ctx.store.members(campaignId);
    const users = members
      .filter((m) => (m.playerId !== null && ch.members.includes(m.playerId)) || (m.role === 'gm' && ch.kind !== 'group'))
      .map((m) => m.userId)
      .filter((u) => u !== except);
    if (users.length > 0) await ctx.notify([...new Set(users)], { campaignId, channelId: ch.id });
  } catch {
    // Ringningen är en bekvämlighet; klienten pollar som reserv.
  }
}

/** Ser till att varje spelare har sin "Ask the GM" (C6). Ett extra anrop bara när någon saknas. */
async function channelsFor(ctx: ServerContext, s: ChatScope): Promise<StoredChatChannel[]> {
  const players = sortedIds(s.state.players) as string[];
  let all = await ctx.store.chatChannels(s.campaignId, s.viewer.userId);
  const solo = new Set(all.filter((c) => c.kind !== 'combat' && c.members.length === 1).map((c) => c.members[0]));
  const missing = players.filter((p) => !solo.has(p));
  if (missing.length > 0) {
    await ctx.store.chatEnsureAskGm(s.campaignId, missing, ctx.now());
    all = await ctx.store.chatChannels(s.campaignId, s.viewer.userId);
  }
  return all;
}

/** Sorteringsnyckel: senaste meddelandet, annars när chatten skapades. En tom "Ask the GM" (skapad automatiskt) sist. */
const activity = (c: StoredChatChannel) => c.lastMessageAt ?? (c.kind === 'ask_gm' ? 0 : c.createdAt);

/**
 * Öppnar en combat-chatt för de inblandade (C4). Skapas alltid, även om gruppen
 * redan har en chatt. Med `combatId` (en strid i motorn) bara en gång per strid (C15).
 */
export async function openCombatChat(
  ctx: ServerContext,
  campaignId: string,
  players: string[],
  opts: { title?: string | null; createdBy: string; combatId?: string | null },
): Promise<StoredChatChannel> {
  const id = ctx.newId();
  const res = await ctx.store.chatCreate({
    id,
    campaignId,
    kind: 'combat',
    members: [...new Set(players)].sort(),
    title: opts.title ?? null,
    combatId: opts.combatId ?? null,
    createdBy: opts.createdBy,
    at: ctx.now(),
  });
  const ch = await ctx.store.chatChannel(campaignId, res.created ? id : res.existingId);
  if (!ch) throw new Error('openCombatChat: the chat was not saved');
  if (res.created) await ring(ctx, campaignId, ch, opts.createdBy);
  return ch;
}

/** Stänger en combat-chatt när striden är över (C5): läsbar, men ingen kan skriva. */
export async function closeCombatChat(ctx: ServerContext, campaignId: string, channelId: string, by: string): Promise<boolean> {
  const ch = await ctx.store.chatChannel(campaignId, channelId);
  if (!ch || ch.kind !== 'combat') return false;
  const ok = await ctx.store.chatClose(channelId, ctx.now());
  if (ok) await ring(ctx, campaignId, ch, by);
  return ok;
}

/** Spelaren bakom en stridande: vampyren själv eller minionens ägare (NPC:er har ingen). */
function combatantPlayer(state: GameState, c: Combatant): string | null {
  if (c.kind === 'player') return state.players[c.id] ? c.id : null;
  const m = state.minions[c.id];
  return m && m.owner.kind === 'player' ? m.owner.id : null;
}

const combatOver = (c: Combat) => c.step === 'ended' || c.outcome !== null;

/**
 * Combat-chattar följer motorns strider (C15), anropas efter varje sparad upplösning:
 * - en strid som pågår och saknar chatt får en, med spelarna bakom båda sidorna;
 * - en strid som är över stängs (C5);
 * - när ronden är helt löst (`final`) stängs också chattar vars strid inte längre finns.
 *   Under en pausad upplösning stängs inget på det sättet, eftersom pausen kan vara själva Stand-off.
 * Chattar som GM öppnade för hand (utan combatId) rörs inte.
 */
export async function syncCombatChats(
  ctx: ServerContext,
  campaignId: string,
  state: GameState,
  opts: { final: boolean; by: string },
): Promise<{ opened: string[]; closed: string[] }> {
  const opened: string[] = [];
  const closed: string[] = [];
  const existing = (await ctx.store.chatChannels(campaignId, opts.by)).filter((ch) => ch.kind === 'combat' && ch.combatId);
  const byCombat = new Map(existing.map((ch) => [ch.combatId!, ch]));
  for (const combatId of sortedIds(state.combats)) {
    const combat = state.combats[combatId]!;
    const ch = byCombat.get(combatId);
    if (combatOver(combat)) {
      if (ch && ch.closedAt === null && (await closeCombatChat(ctx, campaignId, ch.id, opts.by))) closed.push(ch.id);
      continue;
    }
    if (ch) continue;
    const players = [combatantPlayer(state, combat.attacker.combatant), combatantPlayer(state, combat.defender.combatant)].filter(
      (p): p is string => p !== null,
    );
    if (players.length === 0) continue;
    const city = state.cities[combat.cityId]?.name;
    const made = await openCombatChat(ctx, campaignId, players, {
      title: city ? `Combat in ${city}` : null,
      createdBy: opts.by,
      combatId,
    });
    opened.push(made.id);
  }
  if (opts.final) {
    for (const ch of existing) {
      if (ch.closedAt === null && !state.combats[ch.combatId! as keyof GameState['combats']]) {
        if (await closeCombatChat(ctx, campaignId, ch.id, opts.by)) closed.push(ch.id);
      }
    }
  }
  return { opened, closed };
}

type ChatOp = 'chat_channels' | 'chat_messages' | 'chat_send' | 'chat_create' | 'gm_chat_combat_open' | 'gm_chat_combat_close';
type Handler<K extends ChatOp> = (req: Extract<ApiRequest, { op: K }>, ctx: ServerContext) => Promise<ApiResponses[K]>;

export const chatHandlers: { [K in ChatOp]: Handler<K> } = {
  async chat_channels(req, ctx) {
    const s = await scope(ctx, req.campaignId);
    const players: ChatPlayer[] = sortedIds(s.state.players).map((id) => ({ playerId: id, name: nameOf(s.state, id) }));
    const channels = (await channelsFor(ctx, s))
      .filter((c) => canSee(c, s.viewer))
      .sort((a, b) => activity(b) - activity(a) || a.id.localeCompare(b.id))
      .map((c) => summary(c, s));
    return {
      campaignId: s.campaignId,
      me: { role: s.viewer.gm ? 'gm' : 'player', playerId: s.viewer.playerId },
      players,
      channels,
    };
  },

  async chat_messages(req, ctx) {
    const s = await scope(ctx, req.campaignId);
    const ch = await visibleChannel(ctx, s, req.channelId);
    const after = cursor(req.after, 'after');
    const before = cursor(req.before, 'before');
    let rows: StoredChatMessage[];
    let more = false;
    if (after !== undefined) {
      rows = await ctx.store.chatMessages(ch.id, { after, limit: CHAT_PAGE });
    } else {
      rows = await ctx.store.chatMessages(ch.id, { ...(before !== undefined ? { before } : {}), limit: CHAT_PAGE + 1 });
      if (rows.length > CHAT_PAGE) {
        more = true;
        rows = rows.slice(rows.length - CHAT_PAGE);
      }
    }
    const last = rows[rows.length - 1];
    if (last && before === undefined) await ctx.store.chatMarkRead(ch.id, s.viewer.userId, last.id);
    return { channelId: ch.id, messages: rows.map((m) => message(m, s.viewer)), more };
  },

  async chat_send(req, ctx) {
    const s = await scope(ctx, req.campaignId);
    const ch = await visibleChannel(ctx, s, req.channelId);
    if (typeof req.body !== 'string') throw bad('body must be text');
    const body = req.body.trim();
    if (body.length === 0) throw bad('The message is empty');
    if (body.length > CHAT_MAX_BODY) throw bad(`A message can have at most ${CHAT_MAX_BODY} characters`);
    if (ch.closedAt !== null) throw new ApiError(409, 'conflict', 'The chat has ended');
    const row = await ctx.store.chatPost({
      channelId: ch.id,
      authorUser: s.viewer.userId,
      authorPlayer: s.viewer.playerId,
      authorName: s.viewer.playerId ? nameOf(s.state, s.viewer.playerId) : null,
      body,
      at: ctx.now(),
    });
    if (!row) throw new ApiError(409, 'conflict', 'The chat has ended');
    // Det man skriver själv är läst.
    await ctx.store.chatMarkRead(ch.id, s.viewer.userId, row.id);
    await ring(ctx, s.campaignId, ch, s.viewer.userId);
    return { message: message(row, s.viewer) };
  },

  async chat_create(req, ctx) {
    const s = await scope(ctx, req.campaignId);
    const ids = playerIds(req.playerIds, s.state);
    let members: string[];
    let kind: ChatKind;
    if (s.viewer.gm) {
      if (ids.length < 1) throw bad('Choose at least one player');
      members = ids;
      kind = 'gm';
    } else {
      const me = s.viewer.playerId!;
      members = [...new Set([...ids, me])].sort();
      if (members.length < 2) throw bad('Choose at least one other player');
      kind = 'group';
    }
    const id = ctx.newId();
    const res = await ctx.store.chatCreate({
      id,
      campaignId: s.campaignId,
      kind,
      members,
      title: title(req.title),
      createdBy: s.viewer.userId,
      at: ctx.now(),
    });
    if (!res.created) {
      // Bara om den som frågar får se den (GM ser alla; en spelare är alltid med i gruppen hon valde).
      return { ok: false, reason: 'duplicate', channelId: res.existingId };
    }
    const ch = await ctx.store.chatChannel(s.campaignId, id);
    if (!ch) throw new Error('chat_create: the chat was not saved');
    await ring(ctx, s.campaignId, ch, s.viewer.userId);
    return { ok: true, channel: summary(ch, s) };
  },

  async gm_chat_combat_open(req, ctx) {
    const s = await scope(ctx, req.campaignId);
    if (!s.viewer.gm) throw forbidden('Only the GM can do that');
    const ids = playerIds(req.playerIds, s.state);
    if (ids.length < 1) throw bad('Choose at least one player');
    const ch = await openCombatChat(ctx, s.campaignId, ids, { title: title(req.title), createdBy: s.viewer.userId });
    return { channel: summary(ch, s) };
  },

  async gm_chat_combat_close(req, ctx) {
    const s = await scope(ctx, req.campaignId);
    if (!s.viewer.gm) throw forbidden('Only the GM can do that');
    const ch = await visibleChannel(ctx, s, req.channelId);
    if (ch.kind !== 'combat') throw bad('Only combat chats can be ended');
    if (!(await closeCombatChat(ctx, s.campaignId, ch.id, s.viewer.userId))) {
      throw new ApiError(409, 'conflict', 'The chat has already ended');
    }
    return { ok: true };
  },
};
