/**
 * SupabaseStore mot riktig Postgres med migrationen, genom en liten shim som
 * översätter PostgREST-anrop (`POST /rest/v1/rpc/<fn>`) till `select public.<fn>(arg => …)`.
 * Fångar fel i funktionsnamn, argumentnamn och returformat mellan TS och SQL.
 *
 * Körs bara när GAME_TEST_PG_URL är satt (Postgres med stubben och migrationerna,
 * se supabase/tests/run.sh). Annars hoppas den över.
 */
import { describe, expect, it } from 'vitest';
import { DEMO_PLAYERS } from '@vampyre/engine';
import { handle, SupabaseStore, syncCombatChats, type ApiRequest, type ApiResponses, type ServerContext } from '../src/index.js';

const PG_URL = process.env.GAME_TEST_PG_URL;

describe.skipIf(!PG_URL)('SupabaseStore mot Postgres', () => {
  it('hela flödet: skapa, koppla, lämna in, lös, ny rond', async () => {
    const { default: pg } = await import('pg');
    const db = new pg.Client({ connectionString: PG_URL });
    await db.connect();
    try {
      const shim: typeof fetch = async (input, init) => {
        const url = String(input);
        const m = /\/rest\/v1\/rpc\/(\w+)$/.exec(url);
        if (!m) return new Response('{"msg":"okänd url"}', { status: 404 });
        const args = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        const names = Object.keys(args);
        const params = names.map((n) => {
          const v = args[n];
          return v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : v;
        });
        const call = `public.${m[1]}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')})`;
        try {
          await db.query('set role service_role');
          const r = await db.query(`select to_jsonb(x) as r from (select ${call} as x) t`, params).catch(async (e: Error) => {
            if (!/void/.test(e.message)) throw e;
            await db.query(`select ${call}`, params);
            return { rows: [{ r: null }] };
          });
          const value = r.rows[0]?.r ?? null;
          return new Response(value === null ? '' : JSON.stringify(value), { status: 200 });
        } catch (e) {
          return new Response(JSON.stringify({ message: (e as Error).message }), { status: 400 });
        } finally {
          await db.query('reset role');
        }
      };
      const store = new SupabaseStore({ url: 'http://pg', serviceRoleKey: 'k', fetch: shim });

      const ids = { admin: crypto.randomUUID(), prince: crypto.randomUUID() };
      const tag = Date.now();
      await db.query('insert into auth.users (id, email) values ($1, $2), ($3, $4)', [
        ids.admin, `admin-${tag}@example.test`, ids.prince, `prince-${tag}@example.test`,
      ]);
      await db.query(`insert into public.user_roles (user_id, role) values ($1, 'platform_admin')`, [ids.admin]);

      let clock = Date.now();
      const ctx = (userId: string): ServerContext => ({
        userId,
        store,
        auth: store,
        now: () => clock,
        randomSeed: () => crypto.randomUUID(),
        newId: () => crypto.randomUUID(),
      });
      const as =
        (u: string) =>
        <K extends ApiRequest['op']>(req: Extract<ApiRequest, { op: K }>): Promise<ApiResponses[K]> =>
          handle(req, ctx(u));
      const gm = as(ids.admin);
      const prince = as(ids.prince);

      const { campaignId } = await gm({ op: 'gm_create_campaign', name: 'PG-test', demo: true });
      await gm({ op: 'gm_assign', campaignId, email: `PRINCE-${tag}@example.test`, role: 'player', playerId: DEMO_PLAYERS.prince });
      expect(await prince({ op: 'campaigns' })).toMatchObject([
        { campaignId, name: 'PG-test', role: 'player', playerId: DEMO_PLAYERS.prince, stage: 'game', round: { round: 1, status: 'open', autoResolve: true } },
      ]);

      const s1 = await prince({ op: 'screen', campaignId });
      expect(s1.round).toBe(1);
      expect(s1.submission).toBeNull();

      const bleed = { actionId: 'bleed', performer: { kind: 'vampire' as const }, key: 'd1' };
      expect(await prince({ op: 'submit', campaignId, round: 1, actions: [bleed], royalPrivilegesToSpend: 1 })).toEqual({ ok: true });
      expect((await prince({ op: 'screen', campaignId })).submission).toMatchObject({ actions: [bleed], royalPrivilegesToSpend: 1, locked: true });
      await prince({ op: 'unlock', campaignId, round: 1 });
      expect((await prince({ op: 'screen', campaignId })).submission?.locked).toBe(false);

      const st = await gm({ op: 'gm_status', campaignId });
      expect(st.players.find((p) => p.playerId === DEMO_PLAYERS.prince)).toMatchObject({ assigned: true, submitted: true, locked: false });

      clock += 1000;
      expect(await gm({ op: 'gm_resolve', campaignId })).toMatchObject({ status: 'resolved', round: 1, nextRound: 2 });
      expect(await prince({ op: 'status', campaignId })).toMatchObject({ round: 2, phase: 'submission', windowStatus: 'open', autoResolve: true });
      const s2 = await prince({ op: 'screen', campaignId });
      expect(s2.submission).toBeNull();
      expect(s2.view.events.length).toBeGreaterThan(0);
      expect((await gm({ op: 'gm_events', campaignId })).events.length).toBeGreaterThan(0);

      // Vampyrer på kontot (P16): skapa, ändra, ta bort mot riktiga RPC:er.
      const build = {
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
      } as const;
      expect(await prince({ op: 'characters' })).toEqual({ characters: [] });
      expect(await prince({ op: 'character_save', build })).toMatchObject({ ok: true, characterId: 'character-1' });
      expect(await prince({ op: 'character_save', characterId: 'character-1', build: { ...build, name: 'Victor II' } })).toMatchObject({ ok: true });
      expect(await prince({ op: 'character_save', build })).toMatchObject({ ok: true, characterId: 'character-2' });
      expect((await prince({ op: 'character_delete', characterId: 'character-2' })).characters.map((c) => [c.id, c.build.name, c.version])).toEqual([
        ['character-1', 'Victor II', 2],
      ]);
      expect(await store.getBacklog(ids.prince)).toMatchObject({ revision: 4 });
      expect(await gm({ op: 'characters' })).toEqual({ characters: [] });

      // Lobbyn (P21–P26): GM ger titel, spelaren väljer vampyr, GM startar.
      const lobbyId = (await gm({ op: 'gm_create_lobby', name: 'PG-lobby' })).campaignId;
      await gm({ op: 'gm_assign_title', campaignId: lobbyId, email: `prince-${tag}@example.test`, title: 'prince' });
      expect((await prince({ op: 'campaigns' })).find((c) => c.campaignId === lobbyId)).toMatchObject({ stage: 'lobby', playerId: null });
      expect((await prince({ op: 'lobby', campaignId: lobbyId })).eligible.map((c) => c.id)).toEqual(['character-1']);
      expect((await prince({ op: 'lobby_choose', campaignId: lobbyId, characterId: 'character-1' })).choice?.characterId).toBe('character-1');
      const rows = (await gm({ op: 'gm_lobby', campaignId: lobbyId })).rows;
      expect(rows.map((r) => [r.email, r.role])).toEqual([
        [`admin-${tag}@example.test`, 'gm'],
        [`prince-${tag}@example.test`, 'player'],
      ]);
      const started = await gm({ op: 'gm_start_campaign', campaignId: lobbyId, placements: { [`prince-${tag}@example.test`]: 'london' } });
      expect(started.players).toEqual([{ playerId: 'player-1', name: 'Victor II', email: `prince-${tag}@example.test` }]);
      expect((await prince({ op: 'campaigns' })).find((c) => c.campaignId === lobbyId)).toMatchObject({ stage: 'game', playerId: 'player-1' });
      expect((await prince({ op: 'screen', campaignId: lobbyId })).round).toBe(1);
      await expect(prince({ op: 'lobby_leave', campaignId: lobbyId })).rejects.toThrow(/already started/);

      // Inbjudningslänk, GM-roll och borttagning (P32–P37).
      const invited = (await prince({ op: 'gm_create_lobby', name: 'PG-invite' })).campaignId;
      const { token } = await prince({ op: 'gm_invite_reset', campaignId: invited });
      expect(await prince({ op: 'gm_invite', campaignId: invited })).toEqual({ token });
      expect(await gm({ op: 'invite_info', token: token! })).toEqual({ campaignId: invited, name: 'PG-invite', member: false, closedReason: null });
      expect(await gm({ op: 'invite_join', token: token! })).toEqual({ campaignId: invited });
      await prince({ op: 'gm_set_role', campaignId: invited, userId: ids.admin, role: 'gm' });
      expect((await gm({ op: 'campaigns' })).find((c) => c.campaignId === invited)).toMatchObject({ role: 'gm', stage: 'lobby' });
      await prince({ op: 'gm_invite_revoke', campaignId: invited });
      await expect(gm({ op: 'invite_info', token: token! })).rejects.toThrow(/not valid/);
      await gm({ op: 'gm_delete_lobby', campaignId: invited });
      expect((await prince({ op: 'campaigns' })).some((c) => c.campaignId === invited)).toBe(false);

      // Chattar (C1–C14) mot riktiga RPC:er.
      const group = await prince({ op: 'chat_create', campaignId, playerIds: [DEMO_PLAYERS.baron] });
      if (!group.ok) throw new Error('chat_create');
      expect(await gm({ op: 'chat_create', campaignId, playerIds: [DEMO_PLAYERS.baron, DEMO_PLAYERS.prince] })).toEqual({
        ok: false,
        reason: 'duplicate',
        channelId: group.channel.channelId,
      });
      clock += 1000;
      const sent = await prince({ op: 'chat_send', campaignId, channelId: group.channel.channelId, body: 'Meet me' });
      expect(sent.message).toMatchObject({ body: 'Meet me', mine: true, at: clock, author: { kind: 'player', playerId: DEMO_PLAYERS.prince } });
      await gm({ op: 'chat_send', campaignId, channelId: group.channel.channelId, body: 'GM here' });
      const pc = await prince({ op: 'chat_channels', campaignId });
      expect(pc.channels.map((c) => [c.kind, c.unread])).toEqual([
        ['group', 1],
        ['ask_gm', 0],
      ]);
      expect((await prince({ op: 'chat_messages', campaignId, channelId: group.channel.channelId })).messages.map((m) => m.author.kind)).toEqual([
        'player',
        'gm',
      ]);
      expect((await prince({ op: 'chat_channels', campaignId })).channels[0]!.unread).toBe(0);
      await expect(prince({ op: 'chat_messages', campaignId, channelId: 'not-a-uuid' })).rejects.toThrow(/does not exist/);
      const combat = await gm({ op: 'gm_chat_combat_open', campaignId, playerIds: [DEMO_PLAYERS.prince, DEMO_PLAYERS.baron] });
      await gm({ op: 'gm_chat_combat_close', campaignId, channelId: combat.channel.channelId });
      await expect(prince({ op: 'chat_send', campaignId, channelId: combat.channel.channelId, body: 'x' })).rejects.toThrow(/ended/);

      // Automatisk combat-chatt (C15) genom de riktiga RPC:erna: samma strid ger en chatt.
      const g = (await store.load(campaignId))!;
      const fight = {
        id: 'combat-pg',
        cityId: g.state.players[DEMO_PLAYERS.prince]!.location,
        createdRound: g.state.round,
        trigger: { kind: 'action' as const, actionKey: 'k', slot: 1 },
        attacker: { combatant: { kind: 'player' as const, id: DEMO_PLAYERS.prince }, assistingMinions: [], chargeBlood: 0, ambush: false },
        defender: { combatant: { kind: 'player' as const, id: DEMO_PLAYERS.baron }, assistingMinions: [], chargeBlood: 0, ambush: false },
        step: 'standoff' as const,
        pressCount: 0,
        rolls: [],
        outcome: null,
      };
      const fighting = { ...g.state, combats: { 'combat-pg': fight } } as never;
      const sctx = ctx(ids.admin);
      expect((await syncCombatChats(sctx, campaignId, fighting, { final: false, by: ids.admin })).opened).toHaveLength(1);
      expect((await syncCombatChats(sctx, campaignId, fighting, { final: false, by: ids.admin })).opened).toHaveLength(0);
      expect((await syncCombatChats(sctx, campaignId, { ...g.state, combats: {} } as never, { final: true, by: ids.admin })).closed).toHaveLength(1);
      // GM-vyn (G1–G12): granskning, schema, sparka.
      const ov = await gm({ op: 'gm_overview', campaignId });
      expect(ov.players.find((p) => p.playerId === DEMO_PLAYERS.prince)!.member?.email).toBe(`prince-${tag}@example.test`);
      await prince({ op: 'submit', campaignId, round: 2, actions: [bleed], royalPrivilegesToSpend: 0 });
      await gm({ op: 'gm_close_round', campaignId });
      const reopened = await gm({ op: 'gm_reopen_round', campaignId, deadlineHours: 2 });
      expect((await store.load(campaignId))!.round.deadline).toBe(reopened.deadline);
      await gm({ op: 'gm_close_round', campaignId });
      const rv = await gm({
        op: 'gm_review_save',
        campaignId,
        review: { struck: [`${DEMO_PLAYERS.prince}#0`], adjustments: [{ kind: 'blood', playerId: DEMO_PLAYERS.prince, amount: 7, note: 'PG' }] },
      });
      expect(rv.reviewErrors).toEqual([]);
      expect((await gm({ op: 'gm_preview', campaignId })).review.struck).toEqual([`${DEMO_PLAYERS.prince}#0`]);
      const soc = await gm({ op: 'gm_society', campaignId });
      expect(await gm({ op: 'gm_schedule_debate', campaignId, round: 4, templateKey: soc.library[0]!.key })).toEqual({ ok: true });
      // Schemat bytte version; godkännandet läser om.
      expect(await gm({ op: 'gm_approve', campaignId })).toMatchObject({ status: 'resolved', round: 2, nextRound: 3 });
      expect((await gm({ op: 'gm_rundown', campaignId, round: 2 })).rundown.players.find((p) => p.playerId === DEMO_PLAYERS.prince)!.entries[0]!.struck).toBe(true);
      expect((await gm({ op: 'gm_society', campaignId })).schedule.map((x) => x.round)).toEqual([4]);
      expect(await gm({ op: 'gm_kick', campaignId, userId: ids.prince })).toEqual({ ok: true });
      expect((await prince({ op: 'campaigns' })).find((c) => c.campaignId === campaignId)).toBeUndefined();

      // Rondens klocka (RT1–RT7) mot riktiga RPC:er: lobbykampanjen löses av round_tick.
      expect((await prince({ op: 'campaigns' })).find((c) => c.campaignId === lobbyId)?.round).toMatchObject({
        round: 1,
        status: 'open',
        autoResolve: true,
        submitted: false,
      });
      expect(await gm({ op: 'gm_round_settings', campaignId: lobbyId, roundHours: 12 })).toEqual({ autoResolve: true, roundHours: 12 });
      clock += 73 * 3_600_000;
      expect((await handle({ op: 'round_tick' }, { ...ctx(ids.admin), userId: null })).resolved).toBeGreaterThanOrEqual(1);
      const ticked = await prince({ op: 'status', campaignId: lobbyId });
      expect(ticked).toMatchObject({ round: 2, windowStatus: 'open', autoResolve: true, deadline: clock + 12 * 3_600_000 });

      // Spelaren kan inte läsa speltabellerna direkt.
      await db.query('set role authenticated');
      await expect(db.query('select * from public.game_rounds')).rejects.toThrow(/permission denied/);
      await expect(db.query('select * from public.character_backlogs')).rejects.toThrow(/permission denied/);
      await expect(db.query('select * from public.game_lobbies')).rejects.toThrow(/permission denied/);
      await expect(db.query('select * from public.game_chat_messages')).rejects.toThrow(/permission denied/);
      await db.query('reset role');
    } finally {
      await db.end();
    }
  });
});
