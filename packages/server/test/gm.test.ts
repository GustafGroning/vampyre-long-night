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
    newId: () => `id-${++n}`,
  });
  const as =
    (userId: string | null) =>
    <K extends ApiRequest['op']>(req: Extract<ApiRequest, { op: K }>): Promise<ApiResponses[K]> =>
      handle(req, ctx(userId));
  const gm = as(admin);
  const { campaignId } = await gm({ op: 'gm_create_campaign', name: 'Demo', demo: true });
  await gm({ op: 'gm_assign', campaignId, email: 'prince@example.test', role: 'player', playerId: DEMO_PLAYERS.prince });
  await gm({ op: 'gm_assign', campaignId, email: 'baron@example.test', role: 'player', playerId: DEMO_PLAYERS.baron });
  return { store, users: { admin, prince, baron }, as, gm, campaignId, tick: (ms: number) => (clock += ms), now: () => clock };
}

async function rejects(p: Promise<unknown>, status: number): Promise<ApiError> {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(ApiError);
  expect((e as ApiError).status).toBe(status);
  return e as ApiError;
}

describe('GM-vyn: överblick och behörighet (G1)', () => {
  it('GM ser sann identitet, resurser och vem som spelar; spelare nekas', async () => {
    const { gm, as, users, campaignId } = await demo();
    await as(users.prince)({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 0 });
    const o = await gm({ op: 'gm_overview', campaignId });
    expect(o.round).toBe(1);
    const arch = o.players.find((p) => p.playerId === DEMO_PLAYERS.hiddenArchbishop)!;
    expect(arch.faction).toBe('sabbat');
    expect(arch.member).toBeNull();
    const prince = o.players.find((p) => p.playerId === DEMO_PLAYERS.prince)!;
    expect(prince).toMatchObject({ submitted: true, locked: true, member: { email: 'prince@example.test' } });
    expect(o.members.map((m) => m.role).sort()).toEqual(['gm', 'player', 'player']);
    for (const op of ['gm_overview', 'gm_preview', 'gm_society', 'gm_close_round'] as const) {
      await rejects(as(users.prince)({ op, campaignId } as never), 403);
    }
  });
});

describe('granskning av ronden (G2–G6)', () => {
  it('stäng → förhandsvisa → stryk och rätta → godkänn', async () => {
    const { gm, as, users, campaignId, store, now } = await demo();
    const p = as(users.prince);
    await p({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 0 });

    // Förhandsvisning går även på öppen rond, och sparar inget.
    const open = await gm({ op: 'gm_preview', campaignId });
    expect(open.windowStatus).toBe('open');
    const row = open.rundown.players.find((x) => x.playerId === DEMO_PLAYERS.prince)!;
    expect(row.entries[0]).toMatchObject({ actionName: 'Bleed', status: 'resolved' });
    expect((await store.load(campaignId))!.state.round).toBe(1);

    // Rättelser kräver att ronden är stängd.
    await rejects(gm({ op: 'gm_review_save', campaignId, review: { struck: [], adjustments: [] } }), 409);
    await rejects(gm({ op: 'gm_approve', campaignId }), 409);

    await gm({ op: 'gm_close_round', campaignId });
    expect((await p({ op: 'submit', campaignId, round: 1, actions: [], royalPrivilegesToSpend: 0 })).ok).toBe(false);
    expect((await p({ op: 'status', campaignId })).windowStatus).toBe('closed');

    const entryId = `${DEMO_PLAYERS.prince}#0`;
    const reviewed = await gm({
      op: 'gm_review_save',
      campaignId,
      review: {
        struck: [entryId],
        adjustments: [{ kind: 'vp', playerId: DEMO_PLAYERS.prince, amount: 3, note: 'For good roleplay' }],
      },
    });
    const prow = reviewed.rundown.players.find((x) => x.playerId === DEMO_PLAYERS.prince)!;
    expect(prow.entries[0]).toMatchObject({ status: 'rejected', struck: true });
    const before = reviewed.before.find((x) => x.playerId === DEMO_PLAYERS.prince)!;
    const after = reviewed.after.find((x) => x.playerId === DEMO_PLAYERS.prince)!;
    expect(after.vp).toBe(before.vp + 3);
    expect(reviewed.reviewErrors).toEqual([]);
    expect((await gm({ op: 'gm_preview', campaignId })).review.struck).toEqual([entryId]);

    // Ogiltig rättelse: godkännande nekas.
    await gm({ op: 'gm_review_save', campaignId, review: { struck: [], adjustments: [{ kind: 'location', playerId: DEMO_PLAYERS.prince, cityId: 'atlantis', note: '' }] } });
    await rejects(gm({ op: 'gm_approve', campaignId }), 409);
    await gm({
      op: 'gm_review_save',
      campaignId,
      review: { struck: [entryId], adjustments: [{ kind: 'vp', playerId: DEMO_PLAYERS.prince, amount: 3, note: 'For good roleplay' }] },
    });

    const res = await gm({ op: 'gm_approve', campaignId, deadlineHours: 12 });
    expect(res).toMatchObject({ status: 'resolved', round: 1, nextRound: 2 });
    const s = await p({ op: 'screen', campaignId });
    expect(s.round).toBe(2);
    expect(s.window.deadline).toBe(now() + 12 * HOUR);
    expect(s.view.resources.vp).toBe(after.vp);
    expect(JSON.stringify(s.view.events)).toContain('For good roleplay');
    const baron = await as(users.baron)({ op: 'screen', campaignId });
    expect(JSON.stringify(baron.view.events)).not.toContain('For good roleplay');

    // Historiken: samma genomgång efteråt.
    const hist = await gm({ op: 'gm_rundown', campaignId, round: 1 });
    expect(hist.rundown.players.find((x) => x.playerId === DEMO_PLAYERS.prince)!.entries[0]).toMatchObject({ struck: true });
    await rejects(gm({ op: 'gm_rundown', campaignId, round: 2 }), 404);
  });

  it('öppna igen: spelarna kan ändra listan; deadline flyttas', async () => {
    const { gm, as, users, campaignId, now } = await demo();
    await gm({ op: 'gm_close_round', campaignId });
    await rejects(gm({ op: 'gm_close_round', campaignId }), 409);
    const r = await gm({ op: 'gm_reopen_round', campaignId, deadlineHours: 5 });
    expect(r.deadline).toBe(now() + 5 * HOUR);
    expect((await as(users.prince)({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 0 })).ok).toBe(true);
    await rejects(gm({ op: 'gm_reopen_round', campaignId }), 409);
  });

  it('misslyckad commit lämnar ronden stängd', async () => {
    const { gm, campaignId, store } = await demo();
    await gm({ op: 'gm_close_round', campaignId });
    store.commitRound = async () => false;
    await rejects(gm({ op: 'gm_approve', campaignId }), 409);
    expect((await store.load(campaignId))!.round.status).toBe('closed');
  });

  it('formen på granskningen kontrolleras', async () => {
    const { gm, campaignId } = await demo();
    await gm({ op: 'gm_close_round', campaignId });
    await rejects(gm({ op: 'gm_review_save', campaignId, review: { struck: ['nope'], adjustments: [] } }), 400);
    await rejects(gm({ op: 'gm_review_save', campaignId, review: { struck: [], adjustments: [{ kind: 'evil' }] } as never }), 400);
  });
});

describe('Vampiric Society (G9–G10)', () => {
  it('GM ser röster hittills, väljer ur biblioteket och skriver egna debatter', async () => {
    const { gm, as, users, campaignId } = await demo();
    const s0 = await gm({ op: 'gm_society', campaignId });
    expect(s0.current).not.toBeNull();
    expect(s0.library.length).toBeGreaterThan(1);
    const [a] = s0.current!.options;
    await as(users.prince)({ op: 'submit', campaignId, round: 1, actions: [], royalPrivilegesToSpend: 0, votes: { [a!.id]: 1 } });
    const s1 = await gm({ op: 'gm_society', campaignId });
    expect(s1.current!.totals[a!.id]).toBe(1);
    expect(s1.current!.votes).toEqual([{ playerId: DEMO_PLAYERS.prince, name: expect.any(String), votes: { [a!.id]: 1 } }]);

    // Byt rondens debatt till en ur biblioteket.
    const other = s0.library.find((t) => t.key !== s0.current!.key)!;
    expect(await gm({ op: 'gm_schedule_debate', campaignId, round: 1, templateKey: other.key })).toEqual({ ok: true });
    expect((await gm({ op: 'gm_society', campaignId })).current!.title).toBe(other.title);
    const view = await as(users.baron)({ op: 'screen', campaignId });
    expect(view.view.debates.find((d) => d.round === 1)!.title).toBe(other.title);

    // Egen debatt för rond 3; ogiltig nekas med motorns fel.
    const bad = await gm({
      op: 'gm_schedule_debate',
      campaignId,
      round: 3,
      debate: { title: 'Tax', text: '', options: [{ name: 'Yes', text: '', innerCircleVp: false, effects: [] }] },
    });
    expect(bad.ok).toBe(false);
    const ok = await gm({
      op: 'gm_schedule_debate',
      campaignId,
      round: 3,
      debate: {
        title: 'Blood Tax',
        text: 'Should the Barons pay?',
        options: [
          { name: 'Yes', text: 'Barons pay.', innerCircleVp: true, effects: [{ kind: 'blood', amount: -10, who: { titles: ['baron'] } }] },
          { name: 'No', text: '', innerCircleVp: false, effects: [{ kind: 'action_cost', actionId: 'move', actionName: 'x', amount: 5, who: {}, rounds: 2 }] },
        ],
      },
    });
    expect(ok).toEqual({ ok: true });
    const s2 = await gm({ op: 'gm_society', campaignId });
    expect(s2.schedule.map((x) => [x.round, x.title, x.custom])).toEqual([
      [1, other.title, false],
      [3, 'Blood Tax', true],
    ]);
    expect(s2.schedule[1]!.options[1]!.effectLines.join(' ')).toContain('Move');
    // Spelare ser inte schemat.
    expect(JSON.stringify(await as(users.prince)({ op: 'screen', campaignId }))).not.toContain('Blood Tax');

    // Under granskning går rondens debatt inte att byta, men senare ronder går.
    await gm({ op: 'gm_close_round', campaignId });
    await rejects(gm({ op: 'gm_schedule_debate', campaignId, round: 1, templateKey: s0.current!.key }), 409);
    expect(await gm({ op: 'gm_schedule_debate', campaignId, round: 3 })).toEqual({ ok: true });
    expect((await gm({ op: 'gm_society', campaignId })).schedule.map((x) => x.round)).toEqual([1]);
  });
});

describe('sparka spelare (G11)', () => {
  it('spelaren tappar åtkomst; vampyren finns kvar och kan ges till någon annan', async () => {
    const { gm, as, users, campaignId, store } = await demo();
    await rejects(gm({ op: 'gm_kick', campaignId, userId: users.admin }), 400);
    await rejects(as(users.baron)({ op: 'gm_kick', campaignId, userId: users.prince }), 403);
    expect(await gm({ op: 'gm_kick', campaignId, userId: users.prince })).toEqual({ ok: true });
    await rejects(as(users.prince)({ op: 'screen', campaignId }), 404);
    expect(await as(users.prince)({ op: 'campaigns' })).toEqual([]);
    const o = await gm({ op: 'gm_overview', campaignId });
    expect(o.players.find((p) => p.playerId === DEMO_PLAYERS.prince)!.member).toBeNull();
    const newcomer = store.addUser('new@example.test');
    await gm({ op: 'gm_assign', campaignId, email: 'new@example.test', role: 'player', playerId: DEMO_PLAYERS.prince });
    expect((await as(newcomer)({ op: 'screen', campaignId })).view.viewerId).toBe(DEMO_PLAYERS.prince);
  });

  it('i lobbyn försvinner titel och val', async () => {
    const { gm, users, store } = await demo();
    const { campaignId } = await gm({ op: 'gm_create_lobby', name: 'Lobby' });
    await gm({ op: 'gm_assign_title', campaignId, email: 'prince@example.test', title: 'prince' });
    expect(await gm({ op: 'gm_kick', campaignId, userId: users.prince })).toEqual({ ok: true });
    const l = await store.getLobby(campaignId);
    expect(l!.lobby.assignments[users.prince]).toBeUndefined();
    expect(await store.membership(campaignId, users.prince)).toBeNull();
  });
});
