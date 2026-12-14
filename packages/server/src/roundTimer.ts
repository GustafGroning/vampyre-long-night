/**
 * Rondens klocka (docs/backend/round-timer-plan.md, beslut RT1–RT8 i docs/decisions/round-timer.md).
 *
 * En kampanj med automatisk upplösning (RT2) löses när deadline har passerat eller
 * alla kopplade spelare har låst sina listor (RT3), utan att GM godkänner. GM:s
 * strykningar och rättelser från en tidigare granskning läggs på som vid
 * `gm_approve`. Utlösare: `round_tick` (pg_cron varje minut, RT4) och spelarnas
 * `status`-polling när deadline har passerat (RT5).
 */
import { expectedPlayers } from '@vampyre/engine';
import type { RoundSettings } from './api.js';
import { ApiError, bad, int, notFound, requireGm, str, type Handler, type ServerContext } from './handle.js';
import { commitReviewed } from './gm.js';

/** Högst så många kampanjer per anrop, så att edge-funktionen håller sig inom sin tidsgräns. */
export const MAX_RESOLVE_PER_TICK = 10;

export type AdvanceOutcome = 'resolved' | 'held' | 'skipped';

/**
 * Löser kampanjens rond om den är redo och kampanjen har automatisk upplösning.
 * - `resolved`: ronden är löst och nästa öppnad (eller spelet slut).
 * - `held`: ronden stängdes men löstes inte: GM:s rättelser går inte ihop, en strid
 *   pausade upplösningen, eller motorn kastade. Den väntar på GM (granskningen).
 * - `skipped`: inte redo, inte automatisk, eller någon annan hann före.
 */
export async function advanceRound(ctx: ServerContext, campaignId: string): Promise<AdvanceOutcome> {
  const settings = await ctx.store.roundSettings(campaignId);
  if (!settings?.autoResolve) return 'skipped';
  const game = await ctx.store.load(campaignId);
  if (!game) return 'skipped';
  const round = game.round.round;
  if (game.round.status !== 'open' || game.state.phase !== 'submission' || round !== game.state.round) return 'skipped';
  if (ctx.now() < game.round.deadline) {
    // Före deadline: bara om alla spelare som har en användare har låst (RT3).
    // En vampyr utan spelare (sparkad) väntar inte ronden på.
    const expected = new Set<string>(expectedPlayers(game.state));
    const humans = (await ctx.store.assignedPlayers(campaignId)).filter((p) => expected.has(p));
    if (humans.length === 0) return 'skipped';
    const subs = await ctx.store.listSubmissions(campaignId, round);
    if (!humans.every((p) => subs[p]?.locked === true)) return 'skipped';
  }
  // Stäng först: från och med nu nekas inlämning atomiskt (P8). Bara en vinner.
  if (!(await ctx.store.closeRound(campaignId, round))) return 'skipped';
  const closed = { ...game, round: { ...game.round, status: 'closed' as const } };
  try {
    const res = await commitReviewed(ctx, campaignId, closed, settings.roundHours);
    return res.status === 'resolved' ? 'resolved' : 'held';
  } catch (e) {
    // Någon annan ändrade spelet samtidigt (t.ex. GM:s debattschema): öppna igen,
    // så försöker nästa tick. Rättelser som inte går ihop och motorfel väntar på GM.
    if (e instanceof ApiError && e.status === 409 && !e.message.startsWith('Fix the corrections')) {
      await ctx.store.reopenRound(campaignId, round);
    }
    return 'held';
  }
}

function parseSettings(req: { autoResolve?: unknown; roundHours?: unknown }, current: RoundSettings): RoundSettings {
  const next = { ...current };
  if (req.autoResolve !== undefined) {
    if (typeof req.autoResolve !== 'boolean') throw bad('autoResolve must be true or false');
    next.autoResolve = req.autoResolve;
  }
  if (req.roundHours !== undefined) {
    const h = int(req.roundHours, 'roundHours', 1);
    if (h > 1440) throw bad('roundHours must be 1–1440');
    next.roundHours = h;
  }
  return next;
}

export const roundTimerHandlers: { round_tick: Handler<'round_tick'>; gm_round_settings: Handler<'gm_round_settings'> } = {
  async round_tick(_req, ctx) {
    const due = (await ctx.store.dueRounds(ctx.now())).slice(0, MAX_RESOLVE_PER_TICK);
    let resolved = 0;
    let held = 0;
    for (const campaignId of due) {
      let outcome: AdvanceOutcome;
      try {
        outcome = await advanceRound(ctx, campaignId);
      } catch {
        // Lagringsfel: nästa tick försöker igen.
        outcome = 'skipped';
      }
      if (outcome === 'resolved') resolved += 1;
      if (outcome === 'held') held += 1;
    }
    return { checked: due.length, resolved, held };
  },

  async gm_round_settings(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const current = await ctx.store.roundSettings(campaignId);
    if (!current) throw notFound('The campaign has no game');
    if (req.autoResolve === undefined && req.roundHours === undefined) return current;
    const next = parseSettings(req, current);
    if (!(await ctx.store.saveRoundSettings(campaignId, next))) throw notFound('The campaign has no game');
    return next;
  },
};
