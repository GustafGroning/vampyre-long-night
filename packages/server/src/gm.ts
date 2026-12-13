/**
 * GM-vyns operationer (docs/ui/gm-view-plan.md, beslut G1–G12 i docs/decisions/gm.md).
 * Alla kräver GM i kampanjen. GM ser allt, även dold information (B3: full log är GM-only),
 * men inget här når spelarna: spelare får fortfarande bara `buildPlayerView`.
 */
import {
  ACTION_CATALOG,
  CITY_STATS,
  DEBATE_LIBRARY,
  FACTIONS,
  TITLES,
  applyGmAdjustments,
  buildRoundRundown,
  closeRound as closeWindow,
  currentDebate,
  debateSchedule,
  describeOption,
  gmCitySummaries,
  gmCombatSummaries,
  gmPlayerSummaries,
  leaveCampaign,
  optionEffects,
  resolveRound,
  scheduleDebate,
  sortedIds,
  validateGmAdjustments,
  type CityScope,
  type Debate,
  type DebateEffectSpec,
  type DebateTemplate,
  type GameState,
  type GmAdjustment,
  type PlayerId,
  type RoundEvent,
  type RoundResult,
  type RoundWindow,
  type Submission,
  type VampireFilter,
} from '@vampyre/engine';
import type {
  GmDebateInput,
  GmDebateSummary,
  GmPreviewResponse,
  GmResolveResponse,
  RoundReview,
} from './api.js';
import {
  ApiError,
  bad,
  changeLobby,
  combatChats,
  conflict,
  content,
  forbidden,
  hours,
  int,
  loadGame,
  notFound,
  obj,
  requireGm,
  requireUser,
  str,
  text,
  windowOf,
  type Handler,
  type ServerContext,
} from './handle.js';
import type { LoadedGame } from './store.js';

const EMPTY_REVIEW: RoundReview = { struck: [], adjustments: [] };

const reviewOf = (game: LoadedGame): RoundReview => {
  const r = game.round.review;
  return r ? { struck: [...(r.struck ?? [])], adjustments: [...(r.adjustments ?? [])] } : { ...EMPTY_REVIEW };
};

/** Ronden kan granskas: den aktuella rondens fönster, i inlämningsfasen. */
function requireCurrentRound(game: LoadedGame): number {
  if (game.round.round !== game.state.round || game.state.phase !== 'submission') {
    throw conflict(`There is no round to review (round ${game.round.round} is ${game.round.status})`);
  }
  return game.round.round;
}

// ---------------------------------------------------------------------------
// Indata

const ADJUSTMENT_KINDS = ['blood', 'vp', 'location', 'city_stat', 'city_controller'];

function parseAdjustment(v: unknown, at: string): GmAdjustment {
  const a = obj(v, at);
  const kind = str(a.kind, `${at}.kind`);
  if (!ADJUSTMENT_KINDS.includes(kind)) throw bad(`${at}.kind is unknown`);
  const note = text(a.note ?? '', `${at}.note`, 500);
  const n = (x: unknown, name: string) => {
    if (typeof x !== 'number' || !Number.isInteger(x)) throw bad(`${at}.${name} must be a whole number`);
    return x;
  };
  switch (kind) {
    case 'blood':
    case 'vp':
      return { kind, playerId: str(a.playerId, `${at}.playerId`), amount: n(a.amount, 'amount'), note };
    case 'location':
      return { kind, playerId: str(a.playerId, `${at}.playerId`), cityId: str(a.cityId, `${at}.cityId`), note };
    case 'city_stat': {
      const stat = str(a.stat, `${at}.stat`);
      if (!(CITY_STATS as readonly string[]).includes(stat)) throw bad(`${at}.stat is unknown`);
      return { kind, cityId: str(a.cityId, `${at}.cityId`), stat: stat as (typeof CITY_STATS)[number], value: n(a.value, 'value'), note };
    }
    default:
      return {
        kind: 'city_controller',
        cityId: str(a.cityId, `${at}.cityId`),
        playerId: a.playerId === null || a.playerId === undefined ? null : str(a.playerId, `${at}.playerId`),
        note,
      };
  }
}

export function parseReview(v: unknown): RoundReview {
  const r = obj(v, 'review');
  const struck = r.struck ?? [];
  const adjustments = r.adjustments ?? [];
  if (!Array.isArray(struck) || struck.length > 400) throw bad('review.struck must be a list');
  if (!Array.isArray(adjustments) || adjustments.length > 100) throw bad('review.adjustments must be a list of at most 100');
  return {
    struck: [...new Set(struck.map((x, i) => {
      const id = str(x, `review.struck[${i}]`);
      if (!/^[A-Za-z0-9_-]+#\d+$/.test(id)) throw bad(`review.struck[${i}] is not an entry`);
      return id;
    }))],
    adjustments: adjustments.map((a, i) => parseAdjustment(a, `review.adjustments[${i}]`)),
  };
}

function list(v: unknown, name: string, max: number): unknown[] {
  if (!Array.isArray(v)) throw bad(`${name} must be a list`);
  if (v.length > max) throw bad(`${name} has too many entries`);
  return v;
}

const strs = (v: unknown, name: string, allowed: readonly string[]): string[] =>
  list(v, name, 10).map((x, i) => {
    const s = str(x, `${name}[${i}]`);
    if (!allowed.includes(s)) throw bad(`${name}[${i}] is unknown`);
    return s;
  });

function parseWho(v: unknown, at: string): VampireFilter {
  const w = obj(v ?? {}, at);
  return {
    ...(w.factions !== undefined ? { factions: strs(w.factions, `${at}.factions`, FACTIONS) } : {}),
    ...(w.excludeFactions !== undefined ? { excludeFactions: strs(w.excludeFactions, `${at}.excludeFactions`, FACTIONS) } : {}),
    ...(w.titles !== undefined ? { titles: strs(w.titles, `${at}.titles`, TITLES) } : {}),
  } as VampireFilter;
}

function parseScope(v: unknown, at: string): CityScope {
  if (v === 'all' || v === undefined) return 'all';
  const s = obj(v, at);
  return { controllerFactions: strs(s.controllerFactions, `${at}.controllerFactions`, FACTIONS) } as CityScope;
}

function parseEffect(v: unknown, at: string): DebateEffectSpec {
  const e = obj(v, at);
  const kind = str(e.kind, `${at}.kind`);
  const n = (x: unknown, name: string) => {
    if (typeof x !== 'number' || !Number.isInteger(x)) throw bad(`${at}.${name} must be a whole number`);
    return x;
  };
  switch (kind) {
    case 'action_cost': {
      const actionId = str(e.actionId, `${at}.actionId`);
      const def = ACTION_CATALOG[actionId];
      if (!def) throw bad(`${at}: unknown action ${actionId}`);
      return {
        kind,
        actionId,
        actionName: def.name,
        amount: e.amount === 'free' ? 'free' : n(e.amount, 'amount'),
        who: parseWho(e.who, `${at}.who`),
        rounds: e.rounds === null ? null : n(e.rounds, 'rounds'),
        ...(e.intoCities !== undefined && e.intoCities !== null ? { intoCities: parseScope(e.intoCities, `${at}.intoCities`) } : {}),
      };
    }
    case 'city_stat': {
      const stat = str(e.stat, `${at}.stat`);
      if (!(CITY_STATS as readonly string[]).includes(stat)) throw bad(`${at}.stat is unknown`);
      return { kind, stat: stat as (typeof CITY_STATS)[number], amount: n(e.amount, 'amount'), cities: parseScope(e.cities, `${at}.cities`) };
    }
    case 'blood':
    case 'vp':
      return { kind, amount: n(e.amount, 'amount'), who: parseWho(e.who, `${at}.who`) };
    default:
      throw bad(`${at}.kind is unknown`);
  }
}

/** Formen på en egen debatt. Reglerna (2–4 alternativ, Inner Circle-VP) kontrollerar motorn. */
export function parseDebateInput(v: unknown, key: string): DebateTemplate {
  const d = obj(v, 'debate') as Record<string, unknown> & GmDebateInput;
  const options = list(d.options, 'debate.options', 4);
  return {
    key,
    title: text(d.title, 'debate.title', 200).trim(),
    text: text(d.text ?? '', 'debate.text', 2000),
    fromRulebook: false,
    options: options.map((raw, i) => {
      const o = obj(raw, `debate.options[${i}]`);
      return {
        id: `o${i + 1}`,
        name: text(o.name, `debate.options[${i}].name`, 200).trim(),
        text: text(o.text ?? '', `debate.options[${i}].text`, 2000),
        innerCircleVp: o.innerCircleVp === true,
        effects: list(o.effects ?? [], `debate.options[${i}].effects`, 6).map((e, j) =>
          parseEffect(e, `debate.options[${i}].effects[${j}]`),
        ),
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Upplösning med granskning

interface ReviewedRound {
  round: number;
  result: RoundResult;
  /** State och events efter rättelserna (completed). */
  state: GameState | null;
  events: RoundEvent[];
  stored: Record<string, Submission>;
  reviewErrors: string[];
}

/** Löser rondens listor med GM:s strykningar och lägger på rättelserna. Sparar inget. */
async function resolveReviewed(ctx: ServerContext, campaignId: string, game: LoadedGame, review: RoundReview): Promise<ReviewedRound> {
  const round = requireCurrentRound(game);
  const stored = await ctx.store.listSubmissions(campaignId, round);
  const window: RoundWindow = { ...windowOf(game), submissions: stored as Record<PlayerId, Submission> };
  const { submissions } = closeWindow(window, game.state);
  const result = resolveRound(game.state, submissions, game.round.seed, { content: content(ctx), struck: review.struck });
  if (result.status !== 'completed') {
    return { round, result, state: null, events: result.resolution.events, stored, reviewErrors: [] };
  }
  const reviewErrors = validateGmAdjustments(result.state, review.adjustments, content(ctx));
  if (reviewErrors.length > 0) {
    return { round, result, state: result.state, events: result.resolution.events, stored, reviewErrors };
  }
  const adjusted = applyGmAdjustments(result.state, round, review.adjustments, result.resolution.events.length, content(ctx));
  return { round, result, state: adjusted.state, events: [...result.resolution.events, ...adjusted.events], stored, reviewErrors };
}

async function preview(ctx: ServerContext, campaignId: string, game: LoadedGame, review: RoundReview): Promise<GmPreviewResponse> {
  const r = await resolveReviewed(ctx, campaignId, game, review);
  const c = content(ctx);
  const after = r.state ?? game.state;
  const interrupts = r.result.status === 'suspended' ? r.result.interrupts : [];
  return {
    round: r.round,
    windowStatus: game.round.status,
    outcome: r.result.status === 'completed' ? 'completed' : 'suspended',
    // Namn ur state efter ronden, så att nya minions finns med.
    rundown: buildRoundRundown(after, r.round, r.stored as Record<string, Submission>, r.events, c),
    before: gmPlayerSummaries(game.state, c),
    after: gmPlayerSummaries(after, c),
    citiesBefore: gmCitySummaries(game.state),
    citiesAfter: gmCitySummaries(after),
    interrupts: interrupts.map((i) => ({
      id: i.id,
      kind: i.kind,
      entryId: i.entryId,
      text: `${i.kind.replace(/_/g, ' ')} (${i.entryId})`,
    })),
    combats: gmCombatSummaries(after),
    review,
    reviewErrors: r.reviewErrors,
  };
}

// ---------------------------------------------------------------------------
// Vampiric Society

function debateSummary(t: Pick<DebateTemplate, 'key' | 'title' | 'text' | 'fromRulebook' | 'options'>): GmDebateSummary {
  return {
    key: t.key,
    title: t.title,
    text: t.text,
    fromRulebook: t.fromRulebook,
    custom: t.key.startsWith('gm:'),
    options: t.options.map((o) => ({
      id: o.id,
      name: o.name,
      text: o.text,
      innerCircleVp: o.innerCircleVp,
      effectLines: describeOption(o),
    })),
  };
}

function stateDebateSummary(d: Debate): GmDebateSummary {
  return debateSummary({
    key: d.templateKey,
    title: d.title,
    text: d.text ?? '',
    fromRulebook: DEBATE_LIBRARY.find((t) => t.key === d.templateKey)?.fromRulebook ?? false,
    options: d.options.map((o) => ({ id: o.id, name: o.name, text: o.text, innerCircleVp: o.innerCircleVp, effects: optionEffects(o) })),
  });
}

// ---------------------------------------------------------------------------
// Operationer

type GmOps =
  | 'gm_overview'
  | 'gm_close_round'
  | 'gm_reopen_round'
  | 'gm_preview'
  | 'gm_review_save'
  | 'gm_approve'
  | 'gm_rundown'
  | 'gm_society'
  | 'gm_schedule_debate'
  | 'gm_kick';

/**
 * Löser en stängd rond med GM:s granskning och sparar resultatet, och öppnar nästa
 * rond med `deadlineHours`. Används av `gm_approve` och av den automatiska
 * upplösningen (`round_tick`, RT4). Misslyckas den stannar ronden stängd.
 */
export async function commitReviewed(
  ctx: ServerContext,
  campaignId: string,
  game: LoadedGame,
  deadlineHours: number,
): Promise<GmResolveResponse> {
  const round = requireCurrentRound(game);
  let r: ReviewedRound;
  try {
    r = await resolveReviewed(ctx, campaignId, game, reviewOf(game));
  } catch (e) {
    throw new ApiError(500, 'internal', `Resolution failed: ${(e as Error).message}`);
  }
  if (r.reviewErrors.length > 0) throw conflict(`Fix the corrections first: ${r.reviewErrors.join('. ')}`);
  if (r.result.status === 'suspended') {
    const ok = await ctx.store.commitRound({
      campaignId,
      expectedVersion: game.version,
      round,
      outcome: 'suspended',
      state: null,
      events: [],
      resolution: r.result.resolution,
      next: null,
    });
    if (!ok) throw conflict('Could not save the paused resolution');
    // En strid som pausar upplösningen får sin chatt nu (C15), som i gm_resolve.
    await combatChats(ctx, campaignId, r.result.resolution.state, false);
    return { status: 'suspended', round, interrupts: r.result.interrupts.length };
  }
  const state = r.state!;
  const next =
    state.phase === 'submission' ? { round: state.round, seed: ctx.randomSeed(), deadline: ctx.now() + deadlineHours * 3_600_000 } : null;
  const ok = await ctx.store.commitRound({
    campaignId,
    expectedVersion: game.version,
    round,
    outcome: 'resolved',
    state,
    events: r.events,
    resolution: null,
    next,
  });
  // Ronden stannar stängd så att GM kan försöka igen (till skillnad från gm_resolve).
  if (!ok) throw conflict('The game changed during resolution. Try again.');
  await combatChats(ctx, campaignId, state, true);
  return { status: 'resolved', round, nextRound: next?.round ?? null, events: r.events.length };
}

export const gmHandlers: { [K in GmOps]: Handler<K> } = {
  async gm_overview(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const game = await loadGame(ctx, campaignId);
    const members = await ctx.store.members(campaignId);
    const subs = game.round.round === game.state.round ? await ctx.store.listSubmissions(campaignId, game.round.round) : {};
    const byPlayer = new Map(members.filter((m) => m.playerId).map((m) => [m.playerId!, m]));
    return {
      campaignId,
      round: game.state.round,
      maxRounds: game.state.maxRounds,
      phase: game.state.phase,
      window: { status: game.round.status, deadline: game.round.deadline },
      players: gmPlayerSummaries(game.state, content(ctx)).map((p) => {
        const m = byPlayer.get(p.playerId);
        return {
          ...p,
          member: m ? { userId: m.userId, email: m.email, displayName: m.displayName } : null,
          submitted: subs[p.playerId] !== undefined,
          locked: subs[p.playerId]?.locked === true,
        };
      }),
      cities: gmCitySummaries(game.state),
      combats: gmCombatSummaries(game.state),
      members: members.map((m) => ({ ...m, playerId: m.playerId ?? null })),
      review: game.round.review ?? null,
    };
  },

  async gm_close_round(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const game = await loadGame(ctx, campaignId);
    const round = requireCurrentRound(game);
    if (game.round.status !== 'open') throw conflict(`Round ${round} is not open (${game.round.status})`);
    if (!(await ctx.store.closeRound(campaignId, round))) throw conflict(`Round ${round} is already closed`);
    return { ok: true };
  },

  async gm_reopen_round(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const game = await loadGame(ctx, campaignId);
    const round = requireCurrentRound(game);
    if (game.round.status !== 'closed') throw conflict(`Round ${round} is not under review (${game.round.status})`);
    // Utan ny deadline: den gamla, men aldrig redan passerad (då kan ingen lämna in).
    const deadline =
      req.deadlineHours !== undefined
        ? ctx.now() + hours(req.deadlineHours) * 3_600_000
        : Math.max(game.round.deadline, ctx.now() + 3_600_000);
    if (!(await ctx.store.reopenRoundUntil(campaignId, round, deadline))) throw conflict(`Round ${round} is not under review`);
    return { ok: true, deadline };
  },

  async gm_preview(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const game = await loadGame(ctx, campaignId);
    return preview(ctx, campaignId, game, reviewOf(game));
  },

  async gm_review_save(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const review = parseReview(req.review);
    const game = await loadGame(ctx, campaignId);
    const round = requireCurrentRound(game);
    if (game.round.status !== 'closed') throw conflict('Close the round for review before you correct it');
    if (!(await ctx.store.saveReview(campaignId, round, review))) throw conflict('The round is no longer under review');
    return preview(ctx, campaignId, { ...game, round: { ...game.round, review } }, review);
  },

  async gm_approve(req, ctx): Promise<GmResolveResponse> {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    // Utan deadlineHours: kampanjens rondlängd (RT2).
    const deadlineHours =
      req.deadlineHours !== undefined ? hours(req.deadlineHours) : ((await ctx.store.roundSettings(campaignId))?.roundHours ?? hours(undefined));
    const game = await loadGame(ctx, campaignId);
    requireCurrentRound(game);
    if (game.round.status !== 'closed') throw conflict('Close the round for review before you approve it');
    return commitReviewed(ctx, campaignId, game, deadlineHours);
  },

  async gm_rundown(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    const round = int(req.round, 'round', 1);
    await requireGm(ctx, campaignId);
    const game = await loadGame(ctx, campaignId);
    const events = await ctx.store.roundEvents(campaignId, round);
    if (!events) throw notFound(`Round ${round} is not resolved`);
    const subs = await ctx.store.listSubmissions(campaignId, round);
    return { round, rundown: buildRoundRundown(game.state, round, subs, events, content(ctx)) };
  },

  async gm_society(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    await requireGm(ctx, campaignId);
    const game = await loadGame(ctx, campaignId);
    const { state } = game;
    const d = currentDebate(state);
    const subs = game.round.round === state.round ? await ctx.store.listSubmissions(campaignId, state.round) : {};
    const name = (pid: string) => state.players[pid as PlayerId]?.name ?? pid;
    let current = null;
    if (d) {
      const totals: Record<string, number> = Object.fromEntries(d.options.map((o) => [o.id, 0]));
      const votes = sortedIds(subs)
        .filter((pid) => Object.keys(subs[pid]!.votes ?? {}).length > 0)
        .map((pid) => {
          const v = { ...(subs[pid]!.votes ?? {}) };
          for (const [oid, n] of Object.entries(v)) if (oid in totals) totals[oid] = totals[oid]! + n;
          return { playerId: pid, name: name(pid), votes: v };
        });
      current = { ...stateDebateSummary(d), round: d.round, totals, votes };
    }
    return {
      round: state.round,
      maxRounds: state.maxRounds,
      windowStatus: game.round.status,
      current,
      schedule: debateSchedule(state).map((x) => ({ ...debateSummary(x.template), round: x.round })),
      library: (content(ctx).debates ?? []).map(debateSummary),
      past: Object.values(state.debates)
        .filter((x) => x.result)
        .sort((a, b) => a.round - b.round)
        .map((x) => ({
          round: x.round,
          title: x.title,
          winner: x.options.find((o) => o.id === x.result!.winningOptionId)?.name ?? null,
          totals: x.options.map((o) => ({ name: o.name, votes: x.result!.totals[o.id] ?? 0 })),
        })),
      actions: Object.values(ACTION_CATALOG)
        .map((a) => ({ id: a.id, name: a.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  },

  async gm_schedule_debate(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    const round = int(req.round, 'round', 1);
    await requireGm(ctx, campaignId);
    for (let attempt = 0; attempt < 3; attempt++) {
      const game = await loadGame(ctx, campaignId);
      let template: DebateTemplate | null = null;
      if (req.templateKey !== undefined && req.debate !== undefined) throw bad('Choose a debate from the library or write one, not both');
      if (req.templateKey !== undefined) {
        const key = str(req.templateKey, 'templateKey');
        template = (content(ctx).debates ?? []).find((t) => t.key === key) ?? null;
        if (!template) throw notFound('No such debate in the library');
      } else if (req.debate !== undefined) {
        template = parseDebateInput(req.debate, `gm:${round}:${ctx.newId()}`);
      }
      if (round === game.state.round && game.round.status !== 'open') {
        throw conflict('The round is under review. Reopen it to change its debate, or schedule a later round.');
      }
      const res = scheduleDebate(game.state, round, template, content(ctx));
      if (!res.ok) return { ok: false, errors: res.errors };
      if (await ctx.store.saveState(campaignId, game.version, res.state)) return { ok: true };
    }
    throw conflict('The game changed at the same time. Try again.');
  },

  async gm_kick(req, ctx) {
    const campaignId = str(req.campaignId, 'campaignId');
    const userId = str(req.userId, 'userId');
    await requireGm(ctx, campaignId);
    if (userId === requireUser(ctx)) throw bad('You cannot kick yourself');
    const target = await ctx.store.membership(campaignId, userId);
    if (!target) throw notFound('That user is not in the campaign');
    if (target.role === 'gm') throw forbidden('A GM cannot be kicked');
    // I lobbyn försvinner också titeln och valet (G11).
    const lobby = await ctx.store.getLobby(campaignId);
    if (lobby && !lobby.started) {
      await changeLobby(ctx, campaignId, (l) => {
        const { [userId]: _removed, ...assignments } = l.assignments;
        return { ...leaveCampaign(l, userId), assignments };
      });
    }
    if (!(await ctx.store.removeMember(campaignId, userId))) throw conflict('Could not kick the player');
    return { ok: true };
  },
};
