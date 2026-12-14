import { describe, expect, it } from 'vitest';
import { ApiError, MemoryStore, handle, type ApiRequest, type ApiResponses, type ServerContext } from '../src/index.js';
import { MAX_OPEN_LOBBIES } from '../src/campaigns.js';

function setup() {
  const store = new MemoryStore();
  const alice = store.addUser('alice@example.test');
  const bob = store.addUser('bob@example.test');
  const carol = store.addUser('carol@example.test');
  const dave = store.addUser('dave@example.test');
  let n = 0;
  const ctx = (userId: string | null): ServerContext => ({
    userId,
    store,
    auth: store,
    now: () => 1_000_000,
    randomSeed: () => (++n).toString(16).padStart(32, 'a'),
    newId: () => `campaign-${++n}`,
  });
  const as =
    (userId: string | null) =>
    <K extends ApiRequest['op']>(req: Extract<ApiRequest, { op: K }>): Promise<ApiResponses[K]> =>
      handle(req, ctx(userId));
  return { store, users: { alice, bob, carol, dave }, as };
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

/** Alice (vanlig spelare, ingen admin) skapar en kampanj. */
async function aliceCampaign(maxPlayers?: number) {
  const t = setup();
  const alice = t.as(t.users.alice);
  const { campaignId } = await alice({ op: 'gm_create_lobby', name: 'Long Night', ...(maxPlayers ? { maxPlayers } : {}) });
  return { ...t, alice, bob: t.as(t.users.bob), carol: t.as(t.users.carol), campaignId };
}

describe('alla skapar kampanjer (P32)', () => {
  it('en vanlig spelare skapar en kampanj och blir GM i den', async () => {
    const { alice, campaignId } = await aliceCampaign();
    expect(await alice({ op: 'campaigns' })).toEqual([{ campaignId, name: 'Long Night', role: 'gm', playerId: null, stage: 'lobby' }]);
    expect((await alice({ op: 'gm_lobby', campaignId })).rows.map((r) => [r.email, r.role])).toEqual([['alice@example.test', 'gm']]);
  });

  it('namnet krävs och är högst 80 tecken; utloggad får inte', async () => {
    const { as, users } = setup();
    await rejects(as(users.alice)({ op: 'gm_create_lobby', name: '  ' }), 400);
    await rejects(as(users.alice)({ op: 'gm_create_lobby', name: 'x'.repeat(81) }), 400);
    await rejects(as(null)({ op: 'gm_create_lobby', name: 'x' }), 401);
  });

  it(`högst ${MAX_OPEN_LOBBIES} kampanjer som inte startat; en borttagen räknas inte`, async () => {
    const { as, users } = setup();
    const alice = as(users.alice);
    const ids: string[] = [];
    for (let i = 0; i < MAX_OPEN_LOBBIES; i++) ids.push((await alice({ op: 'gm_create_lobby', name: `C${i}` })).campaignId);
    await rejects(alice({ op: 'gm_create_lobby', name: 'one too many' }), 403);
    await alice({ op: 'gm_delete_lobby', campaignId: ids[0]! });
    await alice({ op: 'gm_create_lobby', name: 'now ok' });
  });
});

describe('inbjudningslänk (P35–P36)', () => {
  it('GM skapar en länk; en annan spelare ser kampanjen och går med som spelare utan titel', async () => {
    const { alice, bob, campaignId } = await aliceCampaign();
    expect(await alice({ op: 'gm_invite', campaignId })).toEqual({ token: null });
    const { token } = await alice({ op: 'gm_invite_reset', campaignId });
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(await alice({ op: 'gm_invite', campaignId })).toEqual({ token });

    expect(await bob({ op: 'invite_info', token: token! })).toEqual({ campaignId, name: 'Long Night', member: false, closedReason: null });
    expect(await bob({ op: 'invite_join', token: token! })).toEqual({ campaignId });
    expect(await bob({ op: 'campaigns' })).toEqual([{ campaignId, name: 'Long Night', role: 'player', playerId: null, stage: 'lobby' }]);
    // Två gånger är ofarligt.
    expect(await bob({ op: 'invite_join', token: token! })).toEqual({ campaignId });
    expect((await bob({ op: 'invite_info', token: token! })).member).toBe(true);
    const rows = (await alice({ op: 'gm_lobby', campaignId })).rows;
    expect(rows.map((r) => [r.email, r.role, r.assignment])).toEqual([
      ['alice@example.test', 'gm', null],
      ['bob@example.test', 'player', null],
    ]);
  });

  it('en GM som går med via länken förblir GM', async () => {
    const { alice, campaignId } = await aliceCampaign();
    const { token } = await alice({ op: 'gm_invite_reset', campaignId });
    expect((await alice({ op: 'invite_info', token: token! })).member).toBe(true);
    await alice({ op: 'invite_join', token: token! });
    expect((await alice({ op: 'campaigns' }))[0]!.role).toBe('gm');
  });

  it('ny länk gör den gamla ogiltig; återkallad länk fungerar inte', async () => {
    const { alice, bob, carol, campaignId } = await aliceCampaign();
    const first = (await alice({ op: 'gm_invite_reset', campaignId })).token!;
    const second = (await alice({ op: 'gm_invite_reset', campaignId })).token!;
    expect(second).not.toBe(first);
    const e = await rejects(bob({ op: 'invite_join', token: first }), 404);
    expect(e.message).toMatch(/not valid/);
    await bob({ op: 'invite_join', token: second });
    expect(await alice({ op: 'gm_invite_revoke', campaignId })).toEqual({ token: null });
    await rejects(carol({ op: 'invite_info', token: second }), 404);
    await rejects(carol({ op: 'invite_join', token: second }), 404);
  });

  it('skräp som token ger samma svar som en okänd länk; utloggad får inte', async () => {
    const { bob, as } = await aliceCampaign();
    const a = await rejects(bob({ op: 'invite_info', token: '../etc' }), 404);
    const b = await rejects(bob({ op: 'invite_info', token: 'f'.repeat(32) }), 404);
    expect(a.message).toBe(b.message);
    await rejects(as(null)({ op: 'invite_info', token: 'f'.repeat(32) }), 401);
  });

  it('bara GM ser, skapar och återkallar länken', async () => {
    const { alice, bob, campaignId } = await aliceCampaign();
    const { token } = await alice({ op: 'gm_invite_reset', campaignId });
    await bob({ op: 'invite_join', token: token! });
    await rejects(bob({ op: 'gm_invite', campaignId }), 403);
    await rejects(bob({ op: 'gm_invite_reset', campaignId }), 403);
    await rejects(bob({ op: 'gm_invite_revoke', campaignId }), 403);
  });

  it('full kampanj: ingen fler går med (GM räknas inte)', async () => {
    const { alice, bob, carol, campaignId } = await aliceCampaign(1);
    const { token } = await alice({ op: 'gm_invite_reset', campaignId });
    await bob({ op: 'invite_join', token: token! });
    expect((await carol({ op: 'invite_info', token: token! })).closedReason).toBe('The campaign is full.');
    await rejects(carol({ op: 'invite_join', token: token! }), 409);
  });

  it('startad kampanj: länken tar inte in någon och kan inte förnyas', async () => {
    const { store, alice, carol, campaignId } = await aliceCampaign();
    const { token } = await alice({ op: 'gm_invite_reset', campaignId });
    // Starta direkt i lagringen; starten själv testas i handle.test.ts.
    const l = (await store.getLobby(campaignId))!;
    await store.startCampaign({ campaignId, expectedRevision: l.revision, state: { round: 1 } as never, seed: 's', deadline: 1, players: {} });
    expect((await carol({ op: 'invite_info', token: token! })).closedReason).toBe('The campaign has already started.');
    await rejects(carol({ op: 'invite_join', token: token! }), 409);
    await rejects(alice({ op: 'gm_invite_reset', campaignId }), 409);
    await rejects(alice({ op: 'gm_delete_lobby', campaignId }), 409);
  });
});

describe('GM-rollen per kampanj (P34)', () => {
  it('GM gör en medlem till medspelande GM och tillbaka; titeln ligger kvar', async () => {
    const { alice, bob, campaignId, users } = await aliceCampaign();
    const { token } = await alice({ op: 'gm_invite_reset', campaignId });
    await bob({ op: 'invite_join', token: token! });
    await alice({ op: 'gm_assign_title', campaignId, email: 'bob@example.test', title: 'prince' });
    await alice({ op: 'gm_set_role', campaignId, userId: users.bob, role: 'gm' });
    // Bob är nu GM och kan göra GM-saker.
    const rows = (await bob({ op: 'gm_lobby', campaignId })).rows;
    expect(rows.find((r) => r.userId === users.bob)).toMatchObject({ role: 'gm', assignment: { title: 'prince' } });
    // Bob tar bort Alice som GM; Alice blir spelare.
    await bob({ op: 'gm_set_role', campaignId, userId: users.alice, role: 'player' });
    await rejects(alice({ op: 'gm_lobby', campaignId }), 403);
    // Den sista GM:en kan inte sluta vara GM.
    const e = await rejects(bob({ op: 'gm_set_role', campaignId, userId: users.bob, role: 'player' }), 409);
    expect(e.message).toMatch(/at least one GM/);
  });

  it('bara GM ändrar roller; okänd medlem och okänd roll nekas', async () => {
    const { alice, bob, campaignId, users } = await aliceCampaign();
    const { token } = await alice({ op: 'gm_invite_reset', campaignId });
    await bob({ op: 'invite_join', token: token! });
    await rejects(bob({ op: 'gm_set_role', campaignId, userId: users.bob, role: 'gm' }), 403);
    await rejects(alice({ op: 'gm_set_role', campaignId, userId: users.dave, role: 'gm' }), 404);
    await rejects(alice({ op: 'gm_set_role', campaignId, userId: users.bob, role: 'admin' as never }), 400);
  });

  it('en GM kan inte sparkas förrän rollen tagits bort', async () => {
    const { alice, bob, campaignId, users } = await aliceCampaign();
    const { token } = await alice({ op: 'gm_invite_reset', campaignId });
    await bob({ op: 'invite_join', token: token! });
    await alice({ op: 'gm_set_role', campaignId, userId: users.bob, role: 'gm' });
    await rejects(alice({ op: 'gm_kick', campaignId, userId: users.bob }), 403);
    await alice({ op: 'gm_set_role', campaignId, userId: users.bob, role: 'player' });
    await alice({ op: 'gm_kick', campaignId, userId: users.bob });
    expect(await bob({ op: 'campaigns' })).toEqual([]);
  });
});

describe('ta bort en kampanj som inte startat (P37)', () => {
  it('GM tar bort lobbyn; medlemmar och länk försvinner', async () => {
    const { alice, bob, campaignId } = await aliceCampaign();
    const { token } = await alice({ op: 'gm_invite_reset', campaignId });
    await bob({ op: 'invite_join', token: token! });
    await rejects(bob({ op: 'gm_delete_lobby', campaignId }), 403);
    expect(await alice({ op: 'gm_delete_lobby', campaignId })).toEqual({ ok: true });
    expect(await alice({ op: 'campaigns' })).toEqual([]);
    expect(await bob({ op: 'campaigns' })).toEqual([]);
    await rejects(bob({ op: 'invite_info', token: token! }), 404);
  });
});
