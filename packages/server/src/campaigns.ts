/**
 * Kampanjer utan plattformsadmin (P32–P37, docs/backend/campaign-invites-plan.md):
 * GM-rollen per kampanj, inbjudningslänkar och borttagning av en lobby.
 * Att skapa en kampanj ligger kvar i `handle.ts` (`gm_create_lobby`), med
 * `requireCampaignQuota` härifrån i stället för plattformsadmin.
 */
import type { CampaignRole, InviteInfoResponse } from './api.js';
import {
  bad,
  conflict,
  forbidden,
  notFound,
  requireGm,
  requireUser,
  str,
  type Handler,
  type ServerContext,
} from './handle.js';

/** Högst så många kampanjer i lobbyläge där man är GM (skydd för lagringen, P32). */
export const MAX_OPEN_LOBBIES = 10;

export async function requireCampaignQuota(ctx: ServerContext, userId: string): Promise<void> {
  const open = (await ctx.store.userCampaigns(userId)).filter((c) => c.role === 'gm' && c.stage === 'lobby').length;
  if (open >= MAX_OPEN_LOBBIES) {
    throw forbidden(
      `You are GM of ${open} campaigns that have not started. Start or delete one of them before you create another.`,
    );
  }
}

const INVALID_INVITE = 'This invite link is not valid. Ask the GM for a new one.';

/** Token är 128 slumpbitar i hex från `randomSeed` (i tester ibland ett uuid). Annat behöver inte slås upp. */
function parseToken(v: unknown): string {
  const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!/^[0-9a-f-]{32,64}$/.test(t)) throw notFound(INVALID_INVITE);
  return t;
}

/** Kampanjen bakom länken, och varför man inte kan gå med (P36). */
async function inviteTarget(ctx: ServerContext, token: string, userId: string): Promise<InviteInfoResponse> {
  const target = await ctx.store.inviteCampaign(token);
  if (!target) throw notFound(INVALID_INVITE);
  const member = (await ctx.store.membership(target.campaignId, userId)) !== null;
  const lobby = await ctx.store.getLobby(target.campaignId);
  let closedReason: string | null = null;
  if (!lobby || lobby.started) closedReason = 'The campaign has already started.';
  else {
    const players = (await ctx.store.members(target.campaignId)).filter((m) => m.role === 'player').length;
    if (players >= lobby.lobby.config.maxPlayers) closedReason = 'The campaign is full.';
  }
  return { campaignId: target.campaignId, name: target.name, member, closedReason };
}

async function requireOpenLobby(ctx: ServerContext, campaignId: string): Promise<void> {
  const lobby = await ctx.store.getLobby(campaignId);
  if (!lobby) throw notFound('The campaign has no lobby');
  if (lobby.started) throw conflict('The campaign has already started');
}

type CampaignOps =
  | 'gm_set_role'
  | 'gm_invite'
  | 'gm_invite_reset'
  | 'gm_invite_revoke'
  | 'gm_delete_lobby'
  | 'invite_info'
  | 'invite_join';

export const campaignHandlers: { [K in CampaignOps]: Handler<K> } = {
  async gm_set_role(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    const userId = str(req.userId, 'userId');
    const role: CampaignRole =
      req.role === 'gm' ? 'gm' : req.role === 'player' ? 'player' : (() => { throw bad('role must be gm or player'); })();
    await requireGm(ctx, campaignId);
    const target = await ctx.store.membership(campaignId, userId);
    if (!target) throw notFound('That user is not in the campaign');
    if (target.role === role) return { ok: true };
    if (role === 'player') {
      // Kampanjen ska alltid ha en GM (P34).
      const gms = (await ctx.store.members(campaignId)).filter((m) => m.role === 'gm').length;
      if (gms <= 1) throw conflict('The campaign must have at least one GM');
      const lobby = await ctx.store.getLobby(campaignId);
      const started = !lobby || lobby.started;
      if (started && !target.playerId) throw conflict('A GM without a vampire cannot become a player after the start');
    }
    // Spelar-id och titel ligger kvar: en GM kan också spela (P34).
    await ctx.store.assignMember({ campaignId, userId, role, playerId: target.playerId, displayName: null });
    return { ok: true };
  },

  async gm_invite(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    return { token: await ctx.store.inviteToken(campaignId) };
  },

  async gm_invite_reset(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    await requireOpenLobby(ctx, campaignId);
    const token = ctx.randomSeed();
    await ctx.store.setInviteToken(campaignId, token, requireUser(ctx));
    return { token };
  },

  async gm_invite_revoke(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    await ctx.store.setInviteToken(campaignId, null, requireUser(ctx));
    return { token: null };
  },

  async gm_delete_lobby(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    await requireOpenLobby(ctx, campaignId);
    if (!(await ctx.store.deleteLobby(campaignId))) throw conflict('The campaign has already started');
    return { ok: true };
  },

  async invite_info(req, ctx) {
    const user = requireUser(ctx);
    return inviteTarget(ctx, parseToken(req.token), user);
  },

  async invite_join(req, ctx) {
    const user = requireUser(ctx);
    const info = await inviteTarget(ctx, parseToken(req.token), user);
    if (info.member) return { campaignId: info.campaignId };
    if (info.closedReason) throw conflict(info.closedReason);
    await ctx.store.assignMember({ campaignId: info.campaignId, userId: user, role: 'player', playerId: null, displayName: null });
    return { campaignId: info.campaignId };
  },
};

