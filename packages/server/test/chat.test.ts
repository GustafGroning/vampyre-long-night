import { describe, expect, it } from 'vitest';
import { DEMO_PLAYERS } from '@vampyre/engine';
import { ApiError, MemoryStore, handle, syncCombatChats, type ApiRequest, type ApiResponses, type ServerContext } from '../src/index.js';

const { innerCircle, prince, baron } = DEMO_PLAYERS;

async function setup() {
  const store = new MemoryStore();
  const admin = store.addUser('gm@example.test', { platformAdmin: true });
  const u = {
    admin,
    prince: store.addUser('prince@example.test'),
    baron: store.addUser('baron@example.test'),
    inner: store.addUser('inner@example.test'),
    stranger: store.addUser('stranger@example.test'),
  };
  let clock = 1_000_000;
  let n = 0;
  const pings: { users: string[]; campaignId: string; channelId: string }[] = [];
  const ctx = (userId: string | null): ServerContext => ({
    userId,
    store,
    auth: store,
    now: () => (clock += 1000),
    randomSeed: () => `seed-${++n}`,
    newId: () => `id-${++n}`,
    notify: async (users, payload) => {
      pings.push({ users, ...payload });
    },
  });
  const as =
    (userId: string | null) =>
    <K extends ApiRequest['op']>(req: Extract<ApiRequest, { op: K }>): Promise<ApiResponses[K]> =>
      handle(req, ctx(userId));
  const gm = as(admin);
  const { campaignId } = await gm({ op: 'gm_create_campaign', name: 'Demo', demo: true });
  await gm({ op: 'gm_assign', campaignId, email: 'prince@example.test', role: 'player', playerId: prince });
  await gm({ op: 'gm_assign', campaignId, email: 'baron@example.test', role: 'player', playerId: baron });
  await gm({ op: 'gm_assign', campaignId, email: 'inner@example.test', role: 'player', playerId: innerCircle });
  return { store, u, as, gm, campaignId, pings };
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

describe('chattar: skapa (C1, C3)', () => {
  it('spelare skapar en chatt med en annan spelare; själv räknas alltid med', async () => {
    const t = await setup();
    const res = await t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [baron] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.channel.kind).toBe('group');
    expect(res.channel.members.map((m) => m.playerId)).toEqual([prince, baron].sort());
    expect(res.channel.canWrite).toBe(true);
  });

  it('minst en annan spelare krävs', async () => {
    const t = await setup();
    await rejects(t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [] }), 400);
    await rejects(t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [prince] }), 400);
    await rejects(t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: ['player-99'] }), 400);
  });

  it('ingen gräns på antalet: hela kampanjen i en chatt', async () => {
    const t = await setup();
    const all = Object.values(DEMO_PLAYERS);
    const res = await t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: all });
    expect(res.ok && res.channel.members.length).toBe(all.length);
  });

  it('samma exakta grupp nekas, oavsett ordning och vem som skapar', async () => {
    const t = await setup();
    const first = await t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [baron, innerCircle] });
    if (!first.ok) throw new Error('first');
    const again = await t.as(t.u.baron)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [prince, innerCircle, baron] });
    expect(again).toEqual({ ok: false, reason: 'duplicate', channelId: first.channel.channelId });
    // GM är med i alla chattar, så en GM-chatt med samma spelare är också en dubblett (C3).
    const gm = await t.gm({ op: 'chat_create', campaignId: t.campaignId, playerIds: [innerCircle, baron, prince] });
    expect(gm.ok).toBe(false);
    // En annan grupp går bra.
    const other = await t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [baron] });
    expect(other.ok).toBe(true);
  });

  it('GM skapar chattar med valfria spelare (kind gm)', async () => {
    const t = await setup();
    const res = await t.gm({ op: 'chat_create', campaignId: t.campaignId, playerIds: [prince, baron], title: 'Elysium' });
    expect(res.ok && res.channel.kind).toBe('gm');
    expect(res.ok && res.channel.title).toBe('Elysium');
  });
});

describe('chattar: synlighet (C2, C6)', () => {
  it('spelare ser bara sina chattar; GM ser alla', async () => {
    const t = await setup();
    await t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [baron] });
    const inner = await t.as(t.u.inner)({ op: 'chat_channels', campaignId: t.campaignId });
    expect(inner.channels.map((c) => c.kind)).toEqual(['ask_gm']);
    const baronView = await t.as(t.u.baron)({ op: 'chat_channels', campaignId: t.campaignId });
    expect(baronView.channels.map((c) => c.kind).sort()).toEqual(['ask_gm', 'group']);
    // Rubriken är de andras namn.
    expect(baronView.channels.find((c) => c.kind === 'group')?.title).toBe(baronView.players.find((p) => p.playerId === prince)!.name);
    const gmView = await t.gm({ op: 'chat_channels', campaignId: t.campaignId });
    // Ask the GM för alla fem spelare i demon + gruppen.
    expect(gmView.channels.filter((c) => c.kind === 'ask_gm')).toHaveLength(5);
    expect(gmView.channels.some((c) => c.kind === 'group' && c.canWrite)).toBe(true);
    expect(gmView.me).toEqual({ role: 'gm', playerId: null });
  });

  it('Ask the GM skapas en gång per spelare', async () => {
    const t = await setup();
    await t.as(t.u.prince)({ op: 'chat_channels', campaignId: t.campaignId });
    await t.as(t.u.baron)({ op: 'chat_channels', campaignId: t.campaignId });
    const mine = await t.as(t.u.prince)({ op: 'chat_channels', campaignId: t.campaignId });
    expect(mine.channels.filter((c) => c.kind === 'ask_gm')).toHaveLength(1);
    expect(mine.channels[0]!.title).toBe('Ask the GM');
    expect([...t.store.chats.values()].filter((c) => c.kind === 'ask_gm')).toHaveLength(5);
  });

  it('en annan spelare kan varken läsa eller skriva i en chatt hon inte är med i', async () => {
    const t = await setup();
    const res = await t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [baron] });
    if (!res.ok) throw new Error('create');
    const channelId = res.channel.channelId;
    await t.as(t.u.prince)({ op: 'chat_send', campaignId: t.campaignId, channelId, body: 'secret' });
    await rejects(t.as(t.u.inner)({ op: 'chat_messages', campaignId: t.campaignId, channelId }), 404);
    await rejects(t.as(t.u.inner)({ op: 'chat_send', campaignId: t.campaignId, channelId, body: 'hi' }), 404);
    // Inte medlem i kampanjen alls.
    await rejects(t.as(t.u.stranger)({ op: 'chat_channels', campaignId: t.campaignId }), 404);
    await rejects(t.as(null)({ op: 'chat_channels', campaignId: t.campaignId }), 401);
  });
});

describe('chattar: meddelanden', () => {
  it('skriva, läsa, olästa och GM som skriver i en spelarchatt', async () => {
    const t = await setup();
    const res = await t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [baron] });
    if (!res.ok) throw new Error('create');
    const channelId = res.channel.channelId;
    const sent = await t.as(t.u.prince)({ op: 'chat_send', campaignId: t.campaignId, channelId, body: '  Meet me in London.  ' });
    expect(sent.message.body).toBe('Meet me in London.');
    expect(sent.message.author).toEqual({ kind: 'player', playerId: prince, name: expect.any(String) });
    expect(sent.message.mine).toBe(true);
    await t.gm({ op: 'chat_send', campaignId: t.campaignId, channelId, body: 'The GM is watching.' });

    const before = await t.as(t.u.baron)({ op: 'chat_channels', campaignId: t.campaignId });
    expect(before.channels[0]!.channelId).toBe(channelId); // senast aktiv först
    expect(before.channels[0]!.unread).toBe(2);
    const list = await t.as(t.u.baron)({ op: 'chat_messages', campaignId: t.campaignId, channelId });
    expect(list.messages.map((m) => [m.author.kind, m.mine])).toEqual([
      ['player', false],
      ['gm', false],
    ]);
    // Inga användar-id till klienten.
    expect(JSON.stringify(list)).not.toContain(t.u.prince);
    const after = await t.as(t.u.baron)({ op: 'chat_channels', campaignId: t.campaignId });
    expect(after.channels[0]!.unread).toBe(0);
    // Egna meddelanden är aldrig olästa.
    const princeView = await t.as(t.u.prince)({ op: 'chat_channels', campaignId: t.campaignId });
    expect(princeView.channels.find((c) => c.channelId === channelId)!.unread).toBe(1);

    const newer = await t.as(t.u.baron)({ op: 'chat_messages', campaignId: t.campaignId, channelId, after: list.messages[0]!.id });
    expect(newer.messages).toHaveLength(1);
  });

  it('tomma och för långa meddelanden nekas', async () => {
    const t = await setup();
    const { channels } = await t.as(t.u.prince)({ op: 'chat_channels', campaignId: t.campaignId });
    const channelId = channels[0]!.channelId;
    await rejects(t.as(t.u.prince)({ op: 'chat_send', campaignId: t.campaignId, channelId, body: '   ' }), 400);
    await rejects(t.as(t.u.prince)({ op: 'chat_send', campaignId: t.campaignId, channelId, body: 'x'.repeat(4001) }), 400);
  });

  it('äldre meddelanden hämtas sida för sida', async () => {
    const t = await setup();
    const { channels } = await t.as(t.u.prince)({ op: 'chat_channels', campaignId: t.campaignId });
    const channelId = channels[0]!.channelId;
    for (let i = 0; i < 105; i++) await t.as(t.u.prince)({ op: 'chat_send', campaignId: t.campaignId, channelId, body: `m${i}` });
    const page = await t.gm({ op: 'chat_messages', campaignId: t.campaignId, channelId });
    expect(page.messages).toHaveLength(100);
    expect(page.more).toBe(true);
    expect(page.messages[0]!.body).toBe('m5');
    const older = await t.gm({ op: 'chat_messages', campaignId: t.campaignId, channelId, before: page.messages[0]!.id });
    expect(older.messages.map((m) => m.body)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4']);
    expect(older.more).toBe(false);
  });

  it('ringklockan: medlemmarna utom avsändaren; GM bara för chattar som inte är spelarnas egna', async () => {
    const t = await setup();
    const res = await t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [baron] });
    if (!res.ok) throw new Error('create');
    t.pings.length = 0;
    await t.as(t.u.prince)({ op: 'chat_send', campaignId: t.campaignId, channelId: res.channel.channelId, body: 'hi' });
    expect(t.pings).toEqual([{ users: [t.u.baron], campaignId: t.campaignId, channelId: res.channel.channelId }]);

    const ask = (await t.as(t.u.prince)({ op: 'chat_channels', campaignId: t.campaignId })).channels.find((c) => c.kind === 'ask_gm')!;
    t.pings.length = 0;
    await t.as(t.u.prince)({ op: 'chat_send', campaignId: t.campaignId, channelId: ask.channelId, body: 'question' });
    expect(t.pings[0]!.users).toEqual([t.u.admin]);
  });
});

describe('chattar: combat (C4, C5)', () => {
  it('combat-chatt skapas alltid, även när gruppen redan har en chatt, och kan avslutas', async () => {
    const t = await setup();
    const group = await t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [baron] });
    expect(group.ok).toBe(true);
    const c1 = await t.gm({ op: 'gm_chat_combat_open', campaignId: t.campaignId, playerIds: [prince, baron] });
    const c2 = await t.gm({ op: 'gm_chat_combat_open', campaignId: t.campaignId, playerIds: [baron, prince] });
    expect(c1.channel.kind).toBe('combat');
    expect(c2.channel.channelId).not.toBe(c1.channel.channelId);
    expect(c1.channel.title).toMatch(/^Combat: /);

    const baronView = await t.as(t.u.baron)({ op: 'chat_channels', campaignId: t.campaignId });
    expect(baronView.channels.filter((c) => c.kind === 'combat')).toHaveLength(2);
    const innerView = await t.as(t.u.inner)({ op: 'chat_channels', campaignId: t.campaignId });
    expect(innerView.channels.some((c) => c.kind === 'combat')).toBe(false);

    const channelId = c1.channel.channelId;
    await t.as(t.u.baron)({ op: 'chat_send', campaignId: t.campaignId, channelId, body: 'Deal?' });
    await t.gm({ op: 'gm_chat_combat_close', campaignId: t.campaignId, channelId });
    await rejects(t.as(t.u.baron)({ op: 'chat_send', campaignId: t.campaignId, channelId, body: 'too late' }), 409);
    await rejects(t.gm({ op: 'gm_chat_combat_close', campaignId: t.campaignId, channelId }), 409);
    const closed = (await t.as(t.u.baron)({ op: 'chat_channels', campaignId: t.campaignId })).channels.find((c) => c.channelId === channelId)!;
    expect(closed).toMatchObject({ closed: true, canWrite: false });
    // Historiken finns kvar.
    expect((await t.as(t.u.baron)({ op: 'chat_messages', campaignId: t.campaignId, channelId })).messages).toHaveLength(1);
  });

  it('bara GM öppnar och avslutar combat-chattar, och bara combat-chattar avslutas', async () => {
    const t = await setup();
    await rejects(t.as(t.u.prince)({ op: 'gm_chat_combat_open', campaignId: t.campaignId, playerIds: [baron] }), 403);
    const group = await t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [baron] });
    if (!group.ok) throw new Error('create');
    await rejects(t.gm({ op: 'gm_chat_combat_close', campaignId: t.campaignId, channelId: group.channel.channelId }), 400);
  });
});

describe('chattar: lobby', () => {
  it('chattar öppnar först när kampanjen har startat', async () => {
    const t = await setup();
    const lobby = await t.gm({ op: 'gm_create_lobby', name: 'Lobby' });
    await rejects(t.gm({ op: 'chat_channels', campaignId: lobby.campaignId }), 404);
  });
});

describe('chattar: automatiska combat-chattar (C15)', () => {
  /** En strid i motorns state (motorn skapar inga strider än; steg 3 i effektplanen). */
  function withCombat(t: Awaited<ReturnType<typeof setup>>, step: string, outcome: unknown = null) {
    const c = t.store.campaigns.get(t.campaignId)!;
    const state = c.state as unknown as { combats: Record<string, unknown>; players: Record<string, { location: string }> };
    state.combats = {
      'combat-1': {
        id: 'combat-1',
        cityId: state.players[prince]!.location,
        createdRound: 1,
        trigger: { kind: 'action', actionKey: 'k', slot: 1 },
        attacker: { combatant: { kind: 'player', id: prince }, assistingMinions: [], chargeBlood: 0, ambush: false },
        defender: { combatant: { kind: 'player', id: baron }, assistingMinions: [], chargeBlood: 0, ambush: false },
        step,
        pressCount: 0,
        rolls: [],
        outcome,
      },
    };
    return c.state!;
  }

  it('en ny strid får en chatt, en gång, även om gruppen redan har en chatt; den stängs när striden är över', async () => {
    const t = await setup();
    await t.as(t.u.prince)({ op: 'chat_create', campaignId: t.campaignId, playerIds: [baron] });
    const state = withCombat(t, 'standoff');
    const ctx = { userId: t.u.admin, store: t.store, auth: t.store, now: () => 5_000_000, randomSeed: () => 's', newId: () => crypto.randomUUID() };
    const first = await syncCombatChats(ctx, t.campaignId, state, { final: false, by: t.u.admin });
    expect(first.opened).toHaveLength(1);
    expect((await syncCombatChats(ctx, t.campaignId, state, { final: false, by: t.u.admin })).opened).toHaveLength(0);

    const baronView = await t.as(t.u.baron)({ op: 'chat_channels', campaignId: t.campaignId });
    const combat = baronView.channels.find((c) => c.kind === 'combat')!;
    expect(combat.title).toMatch(/^Combat in /);
    expect(combat.members.map((m) => m.playerId)).toEqual([prince, baron].sort());
    expect(combat.canWrite).toBe(true);
    expect(baronView.channels.some((c) => c.kind === 'group')).toBe(true);
    expect((await t.as(t.u.inner)({ op: 'chat_channels', campaignId: t.campaignId })).channels.some((c) => c.kind === 'combat')).toBe(false);

    await t.as(t.u.baron)({ op: 'chat_send', campaignId: t.campaignId, channelId: combat.channelId, body: 'Deal?' });
    const over = withCombat(t, 'ended', { kind: 'deal' });
    expect((await syncCombatChats(ctx, t.campaignId, over, { final: true, by: t.u.admin })).closed).toEqual([combat.channelId]);
    const after = (await t.as(t.u.baron)({ op: 'chat_channels', campaignId: t.campaignId })).channels.find((c) => c.channelId === combat.channelId)!;
    expect(after).toMatchObject({ closed: true, canWrite: false });
    expect((await t.as(t.u.baron)({ op: 'chat_messages', campaignId: t.campaignId, channelId: combat.channelId })).messages).toHaveLength(1);
  });

  it('pausad upplösning stänger inte en chatt vars strid saknas; löst rond gör det; GM:s egna rörs inte', async () => {
    const t = await setup();
    const state = withCombat(t, 'standoff');
    const ctx = { userId: t.u.admin, store: t.store, auth: t.store, now: () => 5_000_000, randomSeed: () => 's', newId: () => crypto.randomUUID() };
    await syncCombatChats(ctx, t.campaignId, state, { final: false, by: t.u.admin });
    const manual = await t.gm({ op: 'gm_chat_combat_open', campaignId: t.campaignId, playerIds: [innerCircle] });
    const gone = { ...state, combats: {} };
    expect((await syncCombatChats(ctx, t.campaignId, gone, { final: false, by: t.u.admin })).closed).toHaveLength(0);
    expect((await syncCombatChats(ctx, t.campaignId, gone, { final: true, by: t.u.admin })).closed).toHaveLength(1);
    const list = await t.gm({ op: 'chat_channels', campaignId: t.campaignId });
    expect(list.channels.find((c) => c.channelId === manual.channel.channelId)!.closed).toBe(false);
  });

  it('gm_resolve öppnar chatten för en strid som finns efter upplösningen', async () => {
    const t = await setup();
    withCombat(t, 'standoff');
    t.pings.length = 0;
    await t.gm({ op: 'gm_resolve', campaignId: t.campaignId });
    const view = await t.as(t.u.prince)({ op: 'chat_channels', campaignId: t.campaignId });
    expect(view.channels.filter((c) => c.kind === 'combat')).toHaveLength(1);
    expect(t.pings.some((p) => p.users.includes(t.u.prince) && p.users.includes(t.u.baron))).toBe(true);
  });

  it('gm_approve (GM-vyns granskning) öppnar också chatten för en strid', async () => {
    const t = await setup();
    withCombat(t, 'standoff');
    await t.gm({ op: 'gm_close_round', campaignId: t.campaignId });
    await t.gm({ op: 'gm_approve', campaignId: t.campaignId });
    const view = await t.as(t.u.prince)({ op: 'chat_channels', campaignId: t.campaignId });
    expect(view.channels.filter((c) => c.kind === 'combat')).toHaveLength(1);
  });
});
