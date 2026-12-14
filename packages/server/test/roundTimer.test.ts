import { describe, expect, it } from 'vitest';
import { DEMO_PLAYERS, type SubmittedAction } from '@vampyre/engine';
import { ApiError, MemoryStore, handle, type ApiRequest, type ApiResponses, type ServerContext } from '../src/index.js';

const HOUR = 3_600_000;
const bleed: SubmittedAction = { actionId: 'bleed', performer: { kind: 'vampire' }, key: 'd1' };

async function demo() {
  const store = new MemoryStore();
  const admin = store.addUser('gm@example.test', { platformAdmin: true });
  const prince = store.addUser('prince@example.test');
  const baron = store.addUser('baron@example.test');
  let clock = 1_000_000;
  let n = 0;
  const ctx = (userId: string | null): ServerContext => ({
    userId,
    store,
    auth: store,
    now: () => clock,
    randomSeed: () => `seed-${++n}`,
    newId: () => `campaign-${++n}`,
  });
  const as =
    (userId: string | null) =>
    <K extends ApiRequest['op']>(req: Extract<ApiRequest, { op: K }>): Promise<ApiResponses[K]> =>
      handle(req, ctx(userId));
  const gm = as(admin);
  const created = await gm({ op: 'gm_create_campaign', name: 'Demo', demo: true, deadlineHours: 48 });
  const campaignId = created.campaignId;
  await gm({ op: 'gm_assign', campaignId, email: 'prince@example.test', role: 'player', playerId: DEMO_PLAYERS.prince });
  await gm({ op: 'gm_assign', campaignId, email: 'baron@example.test', role: 'player', playerId: DEMO_PLAYERS.baron });
  return {
    store,
    campaignId,
    gm,
    prince: as(prince),
    baron: as(baron),
    cron: as(null),
    tick: (ms: number) => (clock += ms),
    now: () => clock,
  };
}

async function rejects(p: Promise<unknown>, status: number): Promise<void> {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(ApiError);
  expect((e as ApiError).status).toBe(status);
}

describe('automatisk upplösning (RT1–RT5)', () => {
  it('nya kampanjer: automatisk upplösning, rondlängden från starten', async () => {
    const { gm, campaignId } = await demo();
    expect(await gm({ op: 'gm_round_settings', campaignId })).toEqual({ autoResolve: true, roundHours: 48 });
  });

  it('round_tick löser ronden när deadline har passerat, utan inloggning, och öppnar nästa med rondlängden', async () => {
    const { campaignId, prince, cron, tick, now, store } = await demo();
    await prince({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 0 });
    expect(await cron({ op: 'round_tick' })).toEqual({ checked: 0, resolved: 0, held: 0 });
    tick(48 * HOUR);
    expect(await cron({ op: 'round_tick' })).toEqual({ checked: 1, resolved: 1, held: 0 });
    const s = await prince({ op: 'status', campaignId });
    expect(s).toMatchObject({ round: 2, phase: 'submission', windowStatus: 'open', autoResolve: true });
    expect(s.deadline).toBe(now() + 48 * HOUR);
    expect((await store.roundEvents(campaignId, 1))!.length).toBeGreaterThan(0);
    // Inget mer att göra.
    expect(await cron({ op: 'round_tick' })).toEqual({ checked: 0, resolved: 0, held: 0 });
  });

  it('alla kopplade spelare har låst: löses före deadline; en upplåst lista räcker för att vänta', async () => {
    const { campaignId, prince, baron, cron } = await demo();
    await prince({ op: 'submit', campaignId, round: 1, actions: [], royalPrivilegesToSpend: 0 });
    expect((await cron({ op: 'round_tick' })).checked).toBe(0);
    await baron({ op: 'submit', campaignId, round: 1, actions: [], royalPrivilegesToSpend: 0 });
    await baron({ op: 'unlock', campaignId, round: 1 });
    expect((await cron({ op: 'round_tick' })).checked).toBe(0);
    await baron({ op: 'submit', campaignId, round: 1, actions: [], royalPrivilegesToSpend: 0 });
    // Demokampanjen har fler vampyrer utan spelare; de väntar ronden inte på.
    expect(await cron({ op: 'round_tick' })).toEqual({ checked: 1, resolved: 1, held: 0 });
    expect((await prince({ op: 'status', campaignId })).round).toBe(2);
  });

  it('spelarnas status-polling löser ronden när deadline har passerat (RT5)', async () => {
    const { campaignId, prince, tick } = await demo();
    tick(48 * HOUR);
    expect(await prince({ op: 'status', campaignId })).toMatchObject({ round: 2, windowStatus: 'open' });
  });

  it('av: ingenting händer automatiskt; GM godkänner som förut med rondlängden', async () => {
    const { gm, campaignId, prince, cron, tick, now } = await demo();
    expect(await gm({ op: 'gm_round_settings', campaignId, autoResolve: false, roundHours: 24 })).toEqual({
      autoResolve: false,
      roundHours: 24,
    });
    tick(100 * HOUR);
    expect((await cron({ op: 'round_tick' })).checked).toBe(0);
    expect(await prince({ op: 'status', campaignId })).toMatchObject({ round: 1, windowStatus: 'open', autoResolve: false });
    await gm({ op: 'gm_close_round', campaignId });
    await gm({ op: 'gm_approve', campaignId });
    expect((await prince({ op: 'status', campaignId })).deadline).toBe(now() + 24 * HOUR);
  });

  it('GM:s strykningar från en granskning gäller också vid automatisk upplösning', async () => {
    const { gm, campaignId, prince, cron, tick, store } = await demo();
    await prince({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 0 });
    await gm({ op: 'gm_close_round', campaignId });
    await gm({ op: 'gm_review_save', campaignId, review: { struck: [`${DEMO_PLAYERS.prince}#0`], adjustments: [] } });
    await gm({ op: 'gm_reopen_round', campaignId, deadlineHours: 1 });
    tick(2 * HOUR);
    expect((await cron({ op: 'round_tick' })).resolved).toBe(1);
    const events = (await store.roundEvents(campaignId, 1))!;
    expect(JSON.stringify(events)).toContain('"struck":true');
  });

  it('rättelser som inte går ihop: ronden stängs men väntar på GM', async () => {
    const { gm, campaignId, cron, tick, prince } = await demo();
    await gm({ op: 'gm_close_round', campaignId });
    await gm({
      op: 'gm_review_save',
      campaignId,
      review: { struck: [], adjustments: [{ kind: 'vp', playerId: 'player-nobody', amount: 1, note: '' }] },
    });
    await gm({ op: 'gm_reopen_round', campaignId, deadlineHours: 1 });
    tick(2 * HOUR);
    expect(await cron({ op: 'round_tick' })).toEqual({ checked: 1, resolved: 0, held: 1 });
    expect(await prince({ op: 'status', campaignId })).toMatchObject({ round: 1, windowStatus: 'closed' });
    expect((await cron({ op: 'round_tick' })).checked).toBe(0);
  });

  it('gm_round_settings: bara GM, och giltiga värden', async () => {
    const { gm, campaignId, prince } = await demo();
    await rejects(prince({ op: 'gm_round_settings', campaignId }), 403);
    await rejects(gm({ op: 'gm_round_settings', campaignId, roundHours: 0 }), 400);
    await rejects(gm({ op: 'gm_round_settings', campaignId, roundHours: 1441 }), 400);
    await rejects(gm({ op: 'gm_round_settings', campaignId, autoResolve: 'yes' as never }), 400);
    expect(await gm({ op: 'gm_round_settings', campaignId, roundHours: 12 })).toEqual({ autoResolve: true, roundHours: 12 });
  });
});

describe('startsidan (RT6)', () => {
  it('kampanjlistan visar rond, deadline och den egna listan', async () => {
    const { campaignId, prince, gm, now } = await demo();
    const before = (await prince({ op: 'campaigns' }))[0]!;
    expect(before.round).toEqual({
      round: 1,
      maxRounds: 8,
      phase: 'submission',
      status: 'open',
      deadline: now() + 48 * HOUR,
      autoResolve: true,
      submitted: false,
      locked: false,
    });
    await prince({ op: 'submit', campaignId, round: 1, actions: [], royalPrivilegesToSpend: 0 });
    expect((await prince({ op: 'campaigns' }))[0]!.round).toMatchObject({ submitted: true, locked: true });
    // GM utan spelare ser ronden men ingen egen lista.
    expect((await gm({ op: 'campaigns' }))[0]!.round).toMatchObject({ round: 1, submitted: false });
  });
});
