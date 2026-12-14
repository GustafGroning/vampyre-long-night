import { describe, expect, it } from 'vitest';
import { BRITISH_ISLES_MAP, DEMO_PLAYERS, type CharacterBuild, type SubmittedAction } from '@vampyre/engine';
import { ApiError, MemoryStore, handle, handleHttp, type ApiRequest, type ApiResponses, type ServerContext } from '../src/index.js';

const HOUR = 3_600_000;

function setup() {
  const store = new MemoryStore();
  const admin = store.addUser('gm@example.test', { platformAdmin: true });
  const prince = store.addUser('prince@example.test');
  const baron = store.addUser('baron@example.test');
  const stranger = store.addUser('stranger@example.test');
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
  return {
    store,
    users: { admin, prince, baron, stranger },
    as,
    tick: (ms: number) => (clock += ms),
    now: () => clock,
  };
}

async function demoCampaign() {
  const t = setup();
  const gm = t.as(t.users.admin);
  const created = await gm({ op: 'gm_create_campaign', name: 'Demo', demo: true, deadlineHours: 48 });
  await gm({ op: 'gm_assign', campaignId: created.campaignId, email: 'PRINCE@example.test ', role: 'player', playerId: DEMO_PLAYERS.prince });
  await gm({ op: 'gm_assign', campaignId: created.campaignId, email: 'baron@example.test', role: 'player', playerId: DEMO_PLAYERS.baron });
  return { ...t, campaignId: created.campaignId, created };
}

const bleed: SubmittedAction = { actionId: 'bleed', performer: { kind: 'vampire' }, key: 'd1' };

async function rejects(p: Promise<unknown>, status: number): Promise<ApiError> {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(ApiError);
  expect((e as ApiError).status).toBe(status);
  return e as ApiError;
}

describe('kampanj och medlemmar', () => {
  it('admin skapar demokampanjen i rond 1 med öppen inlämning', async () => {
    const { created, as, users, campaignId } = await demoCampaign();
    expect(created.players.map((p) => p.playerId)).toContain(DEMO_PLAYERS.prince);
    expect(await as(users.prince)({ op: 'campaigns' })).toMatchObject([
      {
        campaignId,
        name: 'Demo',
        role: 'player',
        playerId: DEMO_PLAYERS.prince,
        stage: 'game',
        round: { round: 1, status: 'open', submitted: false, locked: false },
      },
    ]);
    expect(await as(users.prince)({ op: 'status', campaignId })).toMatchObject({ round: 1, phase: 'submission', windowStatus: 'open' });
  });

  it('alla inloggade skapar kampanjer (P32), bara GM kopplar spelare', async () => {
    const { as, users, campaignId } = await demoCampaign();
    await rejects(as(null)({ op: 'gm_create_campaign', name: 'x', demo: true }), 401);
    await rejects(
      as(users.prince)({ op: 'gm_assign', campaignId, email: 'stranger@example.test', role: 'gm' }),
      403,
    );
    await rejects(as(null)({ op: 'campaigns' }), 401);
  });

  it('icke-medlem får samma svar som för en kampanj som inte finns', async () => {
    const { as, users, campaignId } = await demoCampaign();
    const a = await rejects(as(users.stranger)({ op: 'screen', campaignId }), 404);
    const b = await rejects(as(users.stranger)({ op: 'screen', campaignId: 'finns-inte' }), 404);
    expect(a.message).toBe(b.message);
  });

  it('en spelare kan bara ha en användare', async () => {
    const { as, users, campaignId, store } = await demoCampaign();
    await as(users.admin)({ op: 'gm_assign', campaignId, email: 'stranger@example.test', role: 'player', playerId: DEMO_PLAYERS.prince });
    expect((await store.membership(campaignId, users.prince))?.playerId).toBeNull();
    await rejects(as(users.prince)({ op: 'screen', campaignId }), 403);
  });

  it('okänd spelare och okänd e-post avvisas', async () => {
    const { as, users, campaignId } = await demoCampaign();
    await rejects(as(users.admin)({ op: 'gm_assign', campaignId, email: 'prince@example.test', role: 'player', playerId: 'player-99' }), 400);
    await rejects(as(users.admin)({ op: 'gm_assign', campaignId, email: 'nobody@example.test', role: 'player', playerId: 'player-1' }), 404);
  });
});

describe('skärmen', () => {
  it('ger spelarens egen vy och ingen lista före inlämning', async () => {
    const { as, users, campaignId } = await demoCampaign();
    const s = await as(users.prince)({ op: 'screen', campaignId });
    expect(s.round).toBe(1);
    expect(s.view.me.name).toBe('Prince Edmund Hale');
    expect(s.window.status).toBe('open');
    expect(s.submission).toBeNull();
  });

  it('läcker inte seed eller andras state', async () => {
    const { as, users, campaignId, store } = await demoCampaign();
    const s = await as(users.prince)({ op: 'screen', campaignId });
    const raw = JSON.stringify(s);
    const game = (await store.load(campaignId))!;
    expect(raw).not.toContain(game.round.seed);
    expect(raw).not.toContain(game.state.seed);
    // Den dolda Archbishopens sanna sekt syns inte för Prince.
    const archbishop = s.view.players.find((p) => p.id === DEMO_PLAYERS.hiddenArchbishop)!;
    expect(JSON.stringify(archbishop)).not.toContain('sabbat');
    expect(raw).not.toContain('"faction":"sabbat"');
  });

  it('GM utan spelare får ingen spelarskärm', async () => {
    const { as, users, campaignId } = await demoCampaign();
    await rejects(as(users.admin)({ op: 'screen', campaignId }), 403);
  });
});

describe('inlämning', () => {
  it('confirm sparar och låser; listan finns kvar vid nästa laddning', async () => {
    const { as, users, campaignId } = await demoCampaign();
    const p = as(users.prince);
    expect(await p({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 1 })).toEqual({ ok: true });
    const s = await p({ op: 'screen', campaignId });
    expect(s.submission).toMatchObject({ actions: [bleed], royalPrivilegesToSpend: 1, locked: true });
  });

  it('röster i Vampiric Society sparas med listan, ogiltiga avvisas, andra ser dem inte', async () => {
    const { as, users, campaignId } = await demoCampaign();
    const p = as(users.prince);
    const debate = (await p({ op: 'screen', campaignId })).view.debates.find((d) => d.round === 1)!;
    const [a, b] = debate.options.map((o) => o.id);
    const tooMany = await p({ op: 'submit', campaignId, round: 1, actions: [], royalPrivilegesToSpend: 0, votes: { [a!]: 3 } });
    expect(tooMany.ok).toBe(false);
    await rejects(p({ op: 'submit', campaignId, round: 1, actions: [], royalPrivilegesToSpend: 0, votes: { [a!]: 'x' } as never }), 400);
    expect(await p({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 0, votes: { [a!]: 1, [b!]: 1 } })).toEqual({ ok: true });
    expect((await p({ op: 'screen', campaignId })).submission!.votes).toEqual({ [a!]: 1, [b!]: 1 });
    const other = await as(users.baron)({ op: 'screen', campaignId });
    expect(other.view.debates.find((d) => d.round === 1)!.myVotes).toEqual({});
  });

  it('Sabbat schemes sparas med listan; fel fördelning och fel form avvisas', async () => {
    const t = await demoCampaign();
    const bishop = t.store.addUser('bishop@example.test');
    await t.as(t.users.admin)({ op: 'gm_assign', campaignId: t.campaignId, email: 'bishop@example.test', role: 'player', playerId: DEMO_PLAYERS.hiddenArchbishop });
    const b = t.as(bishop);
    const base = { op: 'submit' as const, campaignId: t.campaignId, round: 1, actions: [], royalPrivilegesToSpend: 0 };
    // En Sabbat-spelare: högst 1 + 1 = 2 extra actions, och bara till Sabbat.
    expect((await b({ ...base, sabbatScheme: { [DEMO_PLAYERS.hiddenArchbishop]: 3 } })).ok).toBe(false);
    expect((await b({ ...base, sabbatScheme: { [DEMO_PLAYERS.prince]: 1 } })).ok).toBe(false);
    await rejects(b({ ...base, sabbatScheme: [] as never }), 400);
    expect(await b({ ...base, sabbatScheme: { [DEMO_PLAYERS.hiddenArchbishop]: 2 } })).toEqual({ ok: true });
    expect((await b({ op: 'screen', campaignId: t.campaignId })).submission!.sabbatScheme).toEqual({ [DEMO_PLAYERS.hiddenArchbishop]: 2 });
    // Den som inte är Sabbat har inga schemes.
    const p = t.as(t.users.prince);
    expect((await p({ ...base, sabbatScheme: { [DEMO_PLAYERS.prince]: 1 } })).ok).toBe(false);
  });

  it('unlock låser upp men behåller listan', async () => {
    const { as, users, campaignId } = await demoCampaign();
    const p = as(users.prince);
    await p({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 0 });
    expect(await p({ op: 'unlock', campaignId, round: 1 })).toEqual({ ok: true });
    expect((await p({ op: 'screen', campaignId })).submission).toMatchObject({ actions: [bleed], locked: false });
  });

  it('ogiltig lista avvisas helt och sparas inte', async () => {
    const { as, users, campaignId } = await demoCampaign();
    const p = as(users.prince);
    const tooMany = Array.from({ length: 9 }, (_, i) => ({ ...bleed, key: `k${i}` }));
    const res = await p({ op: 'submit', campaignId, round: 1, actions: tooMany, royalPrivilegesToSpend: 0 });
    expect(res.ok).toBe(false);
    expect((await p({ op: 'screen', campaignId })).submission).toBeNull();
  });

  it('skräp i indata avvisas med 400, okända fält tas bort', async () => {
    const { as, users, campaignId, store } = await demoCampaign();
    const p = as(users.prince);
    await rejects(p({ op: 'submit', campaignId, round: 1, actions: 'x' as never, royalPrivilegesToSpend: 0 }), 400);
    await rejects(
      p({ op: 'submit', campaignId, round: 1, actions: [{ actionId: 'bleed', performer: { kind: 'boss' } } as never], royalPrivilegesToSpend: 0 }),
      400,
    );
    await rejects(p({ op: 'submit', campaignId, round: 1, actions: [], royalPrivilegesToSpend: -1 }), 400);
    await p({ op: 'submit', campaignId, round: 1, actions: [{ ...bleed, evil: true } as never], royalPrivilegesToSpend: 0 });
    const saved = (await store.listSubmissions(campaignId, 1))[DEMO_PLAYERS.prince]!;
    expect(saved.actions[0]).toEqual(bleed);
  });

  it('fel rond ger 409, efter deadline nekas inlämning', async () => {
    const { as, users, campaignId, tick } = await demoCampaign();
    const p = as(users.prince);
    await rejects(p({ op: 'submit', campaignId, round: 2, actions: [], royalPrivilegesToSpend: 0 }), 409);
    tick(49 * HOUR);
    const res = await p({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 0 });
    expect(res).toEqual({ ok: false, errors: ['The deadline has passed'] });
  });

  it('spelaren kan bara lämna in för sin egen spelare', async () => {
    const { as, users, campaignId, store } = await demoCampaign();
    await as(users.baron)({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 0 });
    const subs = await store.listSubmissions(campaignId, 1);
    expect(Object.keys(subs)).toEqual([DEMO_PLAYERS.baron]);
    // Prince ser inte Barons lista.
    expect((await as(users.prince)({ op: 'screen', campaignId })).submission).toBeNull();
  });
});

describe('upplösning och ny rond', () => {
  it('GM löser ronden; spelaren får rond 2 med ny vy och tom lista', async () => {
    const { as, users, campaignId, now } = await demoCampaign();
    const p = as(users.prince);
    await p({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 0 });
    const before = await as(users.admin)({ op: 'gm_status', campaignId });
    expect(before.players.find((x) => x.playerId === DEMO_PLAYERS.prince)).toMatchObject({ assigned: true, submitted: true, locked: true });
    expect(before.players.find((x) => x.playerId === DEMO_PLAYERS.innerCircle)).toMatchObject({ assigned: false, submitted: false });

    const r = await as(users.admin)({ op: 'gm_resolve', campaignId, deadlineHours: 24 });
    expect(r).toMatchObject({ status: 'resolved', round: 1, nextRound: 2 });

    expect(await p({ op: 'status', campaignId })).toMatchObject({ round: 2, phase: 'submission', windowStatus: 'open' });
    const s = await p({ op: 'screen', campaignId });
    expect(s.round).toBe(2);
    expect(s.submission).toBeNull();
    expect(s.window.deadline).toBe(now() + 24 * HOUR);
    // 100 − 20 bleed − 20 upkeep + 25 stadsinkomst + bleed-inkomst: blood har ändrats av upplösningen.
    expect(s.view.resources.blood).not.toBe(100);
    // Förra rondens events når vyn (Bleed syns i egen ronduppdatering).
    expect(s.view.events.length).toBeGreaterThan(0);
  });

  it('ronden kan inte lösas två gånger, och inlämning nekas när den är stängd', async () => {
    const { as, users, campaignId, store } = await demoCampaign();
    await store.closeRound(campaignId, 1);
    await rejects(as(users.admin)({ op: 'gm_resolve', campaignId }), 409);
    const res = await as(users.prince)({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 0 });
    expect(res.ok).toBe(false);
    await rejects(as(users.prince)({ op: 'unlock', campaignId, round: 1 }), 409);
  });

  it('upplösningen är deterministisk: samma seed och listor ger samma state', async () => {
    const a = await demoCampaign();
    const b = await demoCampaign();
    for (const t of [a, b]) {
      await t.as(t.users.prince)({ op: 'submit', campaignId: t.campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 0 });
      await t.as(t.users.admin)({ op: 'gm_resolve', campaignId: t.campaignId });
    }
    const sa = (await a.store.load(a.campaignId))!.state;
    const sb = (await b.store.load(b.campaignId))!.state;
    expect(JSON.stringify(sa)).toBe(JSON.stringify(sb));
  });

  it('misslyckad commit öppnar ronden igen', async () => {
    const { as, users, campaignId, store } = await demoCampaign();
    store.commitRound = async () => false;
    await rejects(as(users.admin)({ op: 'gm_resolve', campaignId }), 409);
    expect((await store.load(campaignId))!.round.status).toBe('open');
  });

  it('gm_events ger hela logen bara till GM', async () => {
    const { as, users, campaignId } = await demoCampaign();
    await as(users.admin)({ op: 'gm_resolve', campaignId });
    const e = await as(users.admin)({ op: 'gm_events', campaignId });
    expect(e.round).toBe(1);
    expect(e.events.length).toBeGreaterThan(0);
    await rejects(as(users.prince)({ op: 'gm_events', campaignId }), 403);
  });
});

describe('användare', () => {
  it('admin skapar konton med lösenord', async () => {
    const { as, users, store } = setup();
    const { userId } = await as(users.admin)({ op: 'admin_create_user', email: 'new@example.test', password: 'hemligt123' });
    expect(await store.userIdByEmail('new@example.test')).toBe(userId);
    await rejects(as(users.admin)({ op: 'admin_create_user', email: 'x@example.test', password: 'kort' }), 400);
    await rejects(as(users.prince)({ op: 'admin_create_user', email: 'y@example.test', password: 'hemligt123' }), 403);
  });
});

describe('HTTP', () => {
  it('JWT avgör användaren; fel blir JSON med status', async () => {
    const t = await demoCampaign();
    const deps = {
      userFromToken: async (jwt: string) => (jwt === 'prince-token' ? t.users.prince : null),
      context: () => ({ store: t.store, auth: t.store, now: t.now, randomSeed: () => 's', newId: () => 'id' }),
    };
    const call = (body: unknown, token?: string) =>
      handleHttp(
        new Request('http://x/game', {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: JSON.stringify(body),
        }),
        deps,
      );
    const ok = await call({ op: 'status', campaignId: t.campaignId }, 'prince-token');
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ round: 1, phase: 'submission', windowStatus: 'open' });
    const anon = await call({ op: 'status', campaignId: t.campaignId });
    expect(anon.status).toBe(401);
    expect(await anon.json()).toEqual({ error: { code: 'unauthenticated', message: 'You are not signed in' } });
    expect((await call({ op: 'nope' }, 'prince-token')).status).toBe(400);
    expect((await handleHttp(new Request('http://x/game', { method: 'OPTIONS' }), deps)).headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('oväntade fel läcker inga detaljer', async () => {
    const t = await demoCampaign();
    const logged: unknown[] = [];
    const res = await handleHttp(
      new Request('http://x/game', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: '{"op":"campaigns"}' }),
      {
        userFromToken: async () => t.users.prince,
        context: () => ({
          store: { ...t.store, userCampaigns: async () => { throw new Error('hemlig detalj'); } } as never,
          auth: t.store,
          now: t.now,
          randomSeed: () => 's',
          newId: () => 'id',
        }),
        logError: (e) => logged.push(e),
      },
    );
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('hemlig');
    expect(logged).toHaveLength(1);
  });
});

describe('vampyrer på kontot (P16–P17)', () => {
  const PRINCE_BUILD: CharacterBuild = {
    name: 'Prince Victor',
    concept: '',
    clan: 'nosferatu',
    title: 'prince',
    disguise: null,
    minions: { packageIndex: 0, picks: [{ type: 'primogen', name: 'The Elder' }] },
    masteredDisciplines: ['obfuscate'],
    startingUpgrades: [
      { option: 2, kind: 'city_blood_flow' },
      { option: 3, kind: 'city_intercept' },
    ],
    expPurchases: [{ upgrade: 'unseen' }, { upgrade: 'unseen' }],
  };

  it('en spelare utan kampanj skapar, ändrar och tar bort sina vampyrer', async () => {
    const { as, users } = setup();
    const me = as(users.stranger);
    expect(await me({ op: 'campaigns' })).toEqual([]);
    expect(await me({ op: 'characters' })).toEqual({ characters: [] });

    const created = await me({ op: 'character_save', build: PRINCE_BUILD });
    expect(created).toMatchObject({ ok: true, characterId: 'character-1' });
    const renamed = await me({ op: 'character_save', characterId: 'character-1', build: { ...PRINCE_BUILD, name: 'Victor II' } });
    expect(renamed).toMatchObject({ ok: true, characterId: 'character-1' });
    const second = await me({ op: 'character_save', build: { ...PRINCE_BUILD, name: 'Andra' } });
    expect(second).toMatchObject({ ok: true, characterId: 'character-2' });

    const list = await me({ op: 'characters' });
    expect(list.characters.map((c) => [c.id, c.build.name, c.version])).toEqual([
      ['character-1', 'Victor II', 2],
      ['character-2', 'Andra', 1],
    ]);

    expect((await me({ op: 'character_delete', characterId: 'character-1' })).characters.map((c) => c.id)).toEqual(['character-2']);
    await rejects(me({ op: 'character_delete', characterId: 'character-1' }), 404);
  });

  it('ett ogiltigt bygge sparas inte och ger motorns fel med path', async () => {
    const { as, users, store } = setup();
    const me = as(users.stranger);
    const res = await me({ op: 'character_save', build: { ...PRINCE_BUILD, name: ' ', expPurchases: [] } });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name', 'expPurchases']));
    expect(await store.getBacklog(users.stranger)).toBeNull();
  });

  it('varje konto ser bara sina egna vampyrer', async () => {
    const { as, users } = setup();
    await as(users.prince)({ op: 'character_save', build: PRINCE_BUILD });
    expect(await as(users.baron)({ op: 'characters' })).toEqual({ characters: [] });
    await rejects(as(users.baron)({ op: 'character_save', characterId: 'character-1', build: PRINCE_BUILD }), 404);
    await rejects(as(users.baron)({ op: 'character_delete', characterId: 'character-1' }), 404);
    await rejects(as(null)({ op: 'characters' }), 401);
  });

  it('felaktig form avvisas med 400 innan motorn ser bygget', async () => {
    const { as, users } = setup();
    const me = as(users.stranger);
    const save = (build: unknown) => me({ op: 'character_save', build: build as CharacterBuild });
    await rejects(save(null), 400);
    await rejects(save({ ...PRINCE_BUILD, minions: null }), 400);
    await rejects(save({ ...PRINCE_BUILD, masteredDisciplines: 'obfuscate' }), 400);
    await rejects(save({ ...PRINCE_BUILD, expPurchases: [{ upgrade: '__proto__' }] }), 400);
    await rejects(save({ ...PRINCE_BUILD, startingUpgrades: [{ option: 0, kind: 'constructor' }] }), 400);
    // Okända fält följer inte med in i lagringen.
    const ok = await save({ ...PRINCE_BUILD, ownerId: 'någon annan', extra: 1 });
    expect(ok.ok).toBe(true);
    const saved = (await me({ op: 'characters' })).characters[0]!.build as unknown as Record<string, unknown>;
    expect(saved.ownerId).toBeUndefined();
    expect(saved.extra).toBeUndefined();
  });

  it('en sparning från en annan flik emellan skrivs inte över', async () => {
    const { as, users, store } = setup();
    const me = as(users.stranger);
    await me({ op: 'character_save', build: PRINCE_BUILD });
    // Simulera en samtidig sparning: första försöket att spara får fel revision.
    const real = store.saveBacklog.bind(store);
    let first = true;
    store.saveBacklog = async (u, b, rev) => {
      if (first) {
        first = false;
        const cur = (await store.getBacklog(u))!;
        await real(u, { ...cur.backlog }, cur.revision);
      }
      return real(u, b, rev);
    };
    const res = await me({ op: 'character_save', build: { ...PRINCE_BUILD, name: 'Andra' } });
    expect(res).toMatchObject({ ok: true, characterId: 'character-2' });
    expect((await store.getBacklog(users.stranger))!.revision).toBe(3);
  });
});

describe('lobbyn: välja vampyr till en kampanj (P21–P26)', () => {
  const PRINCE_BUILD: CharacterBuild = {
    name: 'Prince Victor',
    concept: '',
    clan: 'nosferatu',
    title: 'prince',
    disguise: null,
    minions: { packageIndex: 0, picks: [{ type: 'primogen', name: 'The Elder' }] },
    masteredDisciplines: ['obfuscate'],
    startingUpgrades: [
      { option: 2, kind: 'city_blood_flow' },
      { option: 3, kind: 'city_intercept' },
    ],
    expPurchases: [{ upgrade: 'unseen' }, { upgrade: 'unseen' }],
  };
  const BARON_BUILD: CharacterBuild = {
    name: 'Baron Jack',
    concept: '',
    clan: 'brujah',
    title: 'baron',
    disguise: null,
    minions: { packageIndex: 1, picks: [{ type: 'eye', name: 'Watcher' }, { type: 'ghoul', name: 'Muscle' }] },
    masteredDisciplines: ['potence'],
    startingUpgrades: [
      { option: 0, kind: 'extra_discipline', discipline: 'fortitude' },
      { option: 3, kind: 'city_special', special: 'anarch_free_press' },
    ],
    expPurchases: [{ upgrade: 'mastered_discipline', discipline: 'fortitude' }, { upgrade: 'eyes_of_the_night' }, { upgrade: 'my_treasure' }],
  };

  async function lobbyCampaign() {
    const t = setup();
    const gm = t.as(t.users.admin);
    const { campaignId } = await gm({ op: 'gm_create_lobby', name: 'Lobby' });
    await gm({ op: 'gm_assign_title', campaignId, email: 'prince@example.test', title: 'prince' });
    await gm({ op: 'gm_assign_title', campaignId, email: 'baron@example.test', title: 'baron' });
    const prince = t.as(t.users.prince);
    const baron = t.as(t.users.baron);
    await prince({ op: 'character_save', build: PRINCE_BUILD });
    await prince({ op: 'character_save', build: { ...PRINCE_BUILD, name: 'Second Prince' } });
    await prince({ op: 'character_save', build: BARON_BUILD });
    await baron({ op: 'character_save', build: BARON_BUILD });
    return { ...t, gm, prince, baron, campaignId };
  }

  it('spelaren ser kampanjen i lobbyläge, sin titel och bara sina vampyrer med den titeln', async () => {
    const { prince, campaignId } = await lobbyCampaign();
    expect(await prince({ op: 'campaigns' })).toEqual([
      { campaignId, name: 'Lobby', role: 'player', playerId: null, stage: 'lobby' },
    ]);
    const lobby = await prince({ op: 'lobby', campaignId });
    expect(lobby.assignment).toEqual({ title: 'prince', disguise: null });
    expect(lobby.choice).toBeNull();
    expect(lobby.eligible.map((c) => c.build.name)).toEqual(['Prince Victor', 'Second Prince']);
    await rejects(prince({ op: 'screen', campaignId }), 404);
  });

  it('spelaren väljer, byter och lämnar; fel titel nekas', async () => {
    const { prince, campaignId } = await lobbyCampaign();
    const chosen = await prince({ op: 'lobby_choose', campaignId, characterId: 'character-1' });
    expect(chosen.choice).toMatchObject({ characterId: 'character-1', build: { name: 'Prince Victor' } });
    const switched = await prince({ op: 'lobby_choose', campaignId, characterId: 'character-2' });
    expect(switched.choice?.characterId).toBe('character-2');
    const e = await rejects(prince({ op: 'lobby_choose', campaignId, characterId: 'character-3' }), 400);
    expect(e.message).toMatch(/^The character is baron, but you have been given prince/);
    // Det tidigare valet ligger kvar när ett nytt val nekas.
    expect((await prince({ op: 'lobby', campaignId })).choice?.characterId).toBe('character-2');
    await rejects(prince({ op: 'lobby_choose', campaignId, characterId: 'character-99' }), 400);
    expect((await prince({ op: 'lobby_leave', campaignId })).choice).toBeNull();
  });

  it('spelaren ser inte andras titlar; GM ser alla', async () => {
    const { prince, baron, gm, campaignId } = await lobbyCampaign();
    await baron({ op: 'lobby_choose', campaignId, characterId: 'character-1' });
    const own = JSON.stringify(await prince({ op: 'lobby', campaignId }));
    expect(own).not.toContain('baron@example.test');
    expect(own).not.toContain('Baron Jack');
    const all = await gm({ op: 'gm_lobby', campaignId });
    expect(all.rows.map((r) => [r.email, r.role, r.assignment?.title ?? null, r.choice?.build.name ?? null])).toEqual([
      ['gm@example.test', 'gm', null, null],
      ['prince@example.test', 'player', 'prince', null],
      ['baron@example.test', 'player', 'baron', 'Baron Jack'],
    ]);
    expect(all.maps.find((m) => m.key === 'british_isles')?.cities.length).toBeGreaterThan(5);
  });

  it('bara GM ger titlar, ser lobbyn och startar; främlingar ser ingenting', async () => {
    const { prince, campaignId, as, users } = await lobbyCampaign();
    await rejects(as(null)({ op: 'gm_create_lobby', name: 'x' }), 401);
    await rejects(prince({ op: 'gm_assign_title', campaignId, email: 'stranger@example.test', title: 'prince' }), 403);
    await rejects(prince({ op: 'gm_lobby', campaignId }), 403);
    await rejects(prince({ op: 'gm_start_campaign', campaignId, placements: {} }), 403);
    await rejects(as(users.stranger)({ op: 'lobby', campaignId }), 404);
    await rejects(as(users.stranger)({ op: 'lobby_choose', campaignId, characterId: 'character-1' }), 404);
  });

  it('GM kan ta bort en titel; Archbishop kräver förklädnad', async () => {
    const { gm, prince, campaignId } = await lobbyCampaign();
    await prince({ op: 'lobby_choose', campaignId, characterId: 'character-1' });
    await gm({ op: 'gm_assign_title', campaignId, email: 'prince@example.test', title: null });
    expect(await prince({ op: 'lobby', campaignId })).toMatchObject({ assignment: null, choice: null, eligible: [] });
    await rejects(gm({ op: 'gm_assign_title', campaignId, email: 'prince@example.test', title: 'archbishop' }), 400);
    await rejects(gm({ op: 'gm_assign_title', campaignId, email: 'prince@example.test', title: 'justicar' }), 400);
    await gm({ op: 'gm_assign_title', campaignId, email: 'prince@example.test', title: 'archbishop', disguise: 'prince' });
    expect((await prince({ op: 'lobby', campaignId })).eligible).toEqual([]);
  });

  it('GM startar kampanjen: spelarna får sina vampyrer och kan öppna spelet', async () => {
    const { gm, prince, baron, campaignId, store } = await lobbyCampaign();
    await prince({ op: 'lobby_choose', campaignId, characterId: 'character-2' });
    // Inte alla har valt: start nekas.
    const waiting = await rejects(gm({ op: 'gm_start_campaign', campaignId, placements: { 'prince@example.test': 'london' } }), 409);
    expect(waiting.message).toContain('baron@example.test');
    await baron({ op: 'lobby_choose', campaignId, characterId: 'character-1' });
    // Okänd stad: felet pekar ut spelaren med e-post.
    const badCity = await rejects(
      gm({ op: 'gm_start_campaign', campaignId, placements: { 'prince@example.test': 'atlantis', 'baron@example.test': 'glasgow' } }),
      400,
    );
    expect(badCity.message).toContain('prince@example.test');
    await rejects(gm({ op: 'gm_start_campaign', campaignId, placements: { 'nobody@example.test': 'london' } }), 400);

    const started = await gm({
      op: 'gm_start_campaign',
      campaignId,
      placements: { 'PRINCE@example.test': 'london', 'baron@example.test': 'glasgow' },
    });
    expect(started.players).toEqual([
      { playerId: 'player-1', name: 'Second Prince', email: 'prince@example.test' },
      { playerId: 'player-2', name: 'Baron Jack', email: 'baron@example.test' },
    ]);
    expect(await prince({ op: 'campaigns' })).toMatchObject([
      { campaignId, name: 'Lobby', role: 'player', playerId: 'player-1', stage: 'game', round: { round: 1, autoResolve: true } },
    ]);
    const screen = await prince({ op: 'screen', campaignId });
    expect(screen.round).toBe(1);
    expect(screen.window.status).toBe('open');
    const state = (await store.load(campaignId))!.state;
    expect(state.players['player-1' as never]).toMatchObject({ name: 'Second Prince', title: 'prince', location: 'london' });
    expect(state.cities['glasgow' as never]).toMatchObject({ controllerId: 'player-2' });

    // Efter start är lobbyn låst.
    await rejects(prince({ op: 'lobby_leave', campaignId }), 409);
    await rejects(gm({ op: 'gm_start_campaign', campaignId, placements: {} }), 409);
    // Ändringar i backloggen påverkar inte kampanjen (K11).
    await prince({ op: 'character_delete', characterId: 'character-2' });
    expect((await store.load(campaignId))!.state.players['player-1' as never]).toBeDefined();
  });

  describe('GM:s uppsättning (P27–P29)', () => {
    const london = BRITISH_ISLES_MAP.cities.find((c) => c.key === 'london')!;
    const york = BRITISH_ISLES_MAP.cities.find((c) => c.key === 'york')!;
    const glasgow = BRITISH_ISLES_MAP.cities.find((c) => c.key === 'glasgow')!;
    const customMap = {
      key: 'custom',
      name: 'Three cities',
      provisional: false,
      seaRegions: [{ key: 'north_sea', name: 'North Sea' }],
      cities: [
        { ...london, seaRegions: ['north_sea'], sect: 'camarilla' as const },
        { ...york, sect: 'sabbat' as const, problems: [{ key: 'too_many_vampires', name: 'Too many vampires', text: '-20' }] },
        { ...glasgow, isPort: false, seaRegions: [] },
      ],
      adjacencies: [
        ['london', 'york'],
        ['york', 'glasgow'],
      ] as [string, string][],
    };

    it('GM sparar uppsättningen och startar från den: egen karta, sekter, features och artefakter', async () => {
      const { gm, prince, baron, campaignId, store, users } = await lobbyCampaign();
      await prince({ op: 'lobby_choose', campaignId, characterId: 'character-1' });
      await baron({ op: 'lobby_choose', campaignId, characterId: 'character-1' });
      const saved = await gm({
        op: 'gm_setup_save',
        campaignId,
        setup: {
          map: customMap,
          placements: { [users.prince]: 'london' },
          artifacts: { [users.baron]: ['black_gloves'] },
        },
      });
      expect(saved.setup?.map.cities.map((c) => c.key)).toEqual(['london', 'york', 'glasgow']);
      expect(saved.setupIssues?.join()).toMatch(/Baron Jack has no starting location/);
      await rejects(gm({ op: 'gm_start_campaign', campaignId }), 400);

      const ready = await gm({
        op: 'gm_setup_save',
        campaignId,
        setup: { ...saved.setup!, placements: { [users.prince]: 'london', [users.baron]: 'glasgow' } },
      });
      expect(ready.setupIssues).toEqual([]);
      await gm({ op: 'gm_start_campaign', campaignId });

      const state = (await store.load(campaignId))!.state;
      expect(Object.keys(state.cities).sort()).toEqual(['glasgow', 'london', 'york']);
      expect(state.cities['york' as never]).toMatchObject({ allegiance: 'sabbat', controllerId: null });
      expect(state.cities['york' as never]!.problems.map((f) => f.key)).toEqual(['too_many_vampires']);
      expect(state.cities['glasgow' as never]).toMatchObject({ controllerId: 'player-2', allegiance: 'anarch' });
      const baronArtifacts = Object.values(state.artifacts).filter((a) => a.holder.kind === 'player' && a.holder.id === 'player-2');
      expect(baronArtifacts.map((a) => a.definition)).toEqual(['black_gloves']);
      // Sekten syns för spelarna (publik som kartan).
      const view = (await prince({ op: 'screen', campaignId })).view;
      expect(view.cities.find((c) => c.id === 'york')?.allegiance).toBe('sabbat');
      expect(view.map.cities.find((c) => c.id === 'york')?.faction).toBe('sabbat');
    });

    it('gm_map_sources: kartorna i GM:s andra kampanjer med sparad uppsättning (P31)', async () => {
      const { gm, prince, campaignId } = await lobbyCampaign();
      expect(await gm({ op: 'gm_map_sources', campaignId })).toEqual({ maps: [] });
      const other = await gm({ op: 'gm_create_lobby', name: 'Autumn game' });
      await gm({ op: 'gm_create_lobby', name: 'No setup yet' });
      await gm({ op: 'gm_setup_save', campaignId: other.campaignId, setup: { map: customMap, placements: {}, artifacts: {} } });
      // Kampanjens egen karta räknas inte.
      await gm({ op: 'gm_setup_save', campaignId, setup: { map: { ...customMap, name: 'Own' }, placements: {}, artifacts: {} } });
      const r = await gm({ op: 'gm_map_sources', campaignId });
      expect(r.maps.map((m) => [m.campaignId, m.campaignName, m.map.name])).toEqual([[other.campaignId, 'Autumn game', 'Three cities']]);
      // Spelare får inte se GM:s kartor.
      await rejects(prince({ op: 'gm_map_sources', campaignId }), 403);
    });

    it('formen kontrolleras; bara GM sparar', async () => {
      const { gm, prince, campaignId } = await lobbyCampaign();
      await rejects(gm({ op: 'gm_setup_save', campaignId, setup: { map: { ...customMap, cities: 'x' } } as never }), 400);
      await rejects(
        gm({ op: 'gm_setup_save', campaignId, setup: { map: customMap, placements: {}, artifacts: { u: ['excalibur'] } } as never }),
        400,
      );
      await rejects(prince({ op: 'gm_setup_save', campaignId, setup: { map: customMap, placements: {}, artifacts: {} } }), 403);
      expect((await gm({ op: 'gm_lobby', campaignId })).setup).toBeNull();
    });

    it('GM lägger till spelare och slumpar titlar; fel antal nekas; den som får annan titel väljer om', async () => {
      const { gm, prince, campaignId, users } = await lobbyCampaign();
      await prince({ op: 'lobby_choose', campaignId, characterId: 'character-1' });
      const added = await gm({ op: 'gm_add_player', campaignId, email: 'stranger@example.test' });
      expect(added.rows.find((r) => r.userId === users.stranger)).toMatchObject({ role: 'player', assignment: null });
      await rejects(gm({ op: 'gm_randomize_titles', campaignId, counts: { prince: 2 } }), 400);
      await rejects(gm({ op: 'gm_randomize_titles', campaignId, counts: { emperor: 3 } as never }), 400);
      const r = await gm({ op: 'gm_randomize_titles', campaignId, counts: { inner_circle: 1, prince: 1, archbishop: 1 } });
      const players = r.rows.filter((row) => row.role === 'player');
      expect(players.map((p) => p.assignment?.title).sort()).toEqual(['archbishop', 'inner_circle', 'prince']);
      const princeRow = r.rows.find((row) => row.userId === users.prince)!;
      expect(princeRow.choice === null).toBe(princeRow.assignment?.title !== 'prince');
      expect(r.rows.find((row) => row.role === 'gm')?.assignment).toBeNull();
    });
  });
});
