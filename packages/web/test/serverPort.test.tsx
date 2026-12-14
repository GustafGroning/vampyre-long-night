/**
 * Serverläget mot den riktiga serverlogiken (`handle` + MemoryStore), utan HTTP:
 * inloggad spelare, inlämning, omladdning, upplåsning och ny rond.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_CONTENT, DEMO_PLAYERS, createDemoRound, buildPlayerView } from '@vampyre/engine';
import { MemoryStore, handle, type ServerContext } from '@vampyre/server';
import { Root } from '../src/Root';
import { ApiClientError, type ApiClient } from '../src/server/apiClient';
import type { AuthClient, AuthUser } from '../src/server/auth';
import { loadServerScreen } from '../src/server/serverPort';
import { isNewRound } from '../src/server/useRoundWatcher';
import { restoreDraft, toSubmitted } from '../src/screen/viewPort';
import type { DraftAction } from '../src/screen/model';

afterEach(cleanup);

async function world() {
  const store = new MemoryStore();
  const gm = store.addUser('gm@test', { platformAdmin: true });
  const prince = store.addUser('prince@test');
  const ctx = (userId: string | null): ServerContext => ({
    userId,
    store,
    auth: store,
    now: () => 1_000,
    randomSeed: () => 'seed',
    newId: () => 'camp-1',
  });
  const { campaignId } = await handle({ op: 'gm_create_campaign', name: 'Test', demo: true }, ctx(gm));
  await handle({ op: 'gm_assign', campaignId, email: 'prince@test', role: 'player', playerId: DEMO_PLAYERS.prince }, ctx(gm));
  const apiFor = (userId: string | null): ApiClient => ({
    async call(req) {
      try {
        return (await handle(req as never, ctx(userId))) as never;
      } catch (e) {
        const err = e as { status?: number; code?: string; message: string };
        throw new ApiClientError(err.status ?? 500, err.code ?? 'internal', err.message);
      }
    },
  });
  const resolve = () => handle({ op: 'gm_resolve', campaignId }, ctx(gm));
  return { store, campaignId, apiFor, resolve, users: { gm, prince } };
}

function fakeAuth(user: AuthUser | null): AuthClient & { set(u: AuthUser | null): void } {
  let current = user;
  const ls = new Set<(u: AuthUser | null) => void>();
  return {
    currentUser: async () => current,
    accessToken: async () => (current ? 'token' : null),
    signIn: async (email) => {
      if (email !== 'prince@test') return { error: 'Wrong email or password' };
      current = { id: 'p', email };
      ls.forEach((l) => l(current));
      return { error: null };
    },
    signUp: async (email) => {
      current = { id: 'new', email };
      ls.forEach((l) => l(current));
      return { error: null };
    },
    signOut: async () => {
      current = null;
      ls.forEach((l) => l(null));
    },
    onChange: (cb) => {
      ls.add(cb);
      return () => ls.delete(cb);
    },
    set(u) {
      current = u;
      ls.forEach((l) => l(u));
    },
  };
}

describe('restoreDraft', () => {
  it('bygger tillbaka radtexter, även när en Move ändrar var nästa action sker', () => {
    const { state, events } = createDemoRound();
    const view = buildPlayerView(state, DEFAULT_CONTENT, DEMO_PLAYERS.prince, { events });
    const draft: DraftAction[] = [
      { uid: 'a', actionId: 'move', performer: { kind: 'vampire' }, params: { to: 'south' }, paramLabels: { to: 'South' } },
      { uid: 'b', actionId: 'bleed', performer: { kind: 'vampire' }, params: {}, paramLabels: {} },
    ];
    const restored = restoreDraft(view, DEFAULT_CONTENT, draft.map(toSubmitted));
    expect(restored).toEqual(draft);
  });

  it('en entry utan key får ett eget uid', () => {
    const { state } = createDemoRound();
    const view = buildPlayerView(state, DEFAULT_CONTENT, DEMO_PLAYERS.prince);
    const [r] = restoreDraft(view, DEFAULT_CONTENT, [{ actionId: 'bleed', performer: { kind: 'vampire' } }]);
    expect(r!.uid).toBe('restored-1');
  });
});

describe('serverporten', () => {
  it('lämnar in, och efter omladdning är listan kvar och låst', async () => {
    const w = await world();
    const api = w.apiFor(w.users.prince);
    const first = await loadServerScreen(api, w.campaignId);
    expect(first.port.initialDraft()).toEqual([]);
    const draft: DraftAction[] = [{ uid: 'k1', actionId: 'bleed', performer: { kind: 'vampire' }, params: {}, paramLabels: {} }];
    expect(await first.port.confirm(draft, { royalPrivilegesToSpend: 1 })).toEqual({ ok: true, errors: [] });
    expect(first.port.isLocked()).toBe(true);

    const again = await loadServerScreen(api, w.campaignId);
    expect(again.port.isLocked()).toBe(true);
    expect(again.port.initialDraft()).toEqual([{ ...draft[0], paramLabels: {} }]);
    expect(again.port.initialExtras()).toEqual({ royalPrivilegesToSpend: 1, votes: {} });

    await again.port.unlock();
    expect(again.port.isLocked()).toBe(false);
    expect((await loadServerScreen(api, w.campaignId)).port.isLocked()).toBe(false);
  });

  it('serverns valideringsfel och stängd rond blir fel i panelen, inte undantag', async () => {
    const w = await world();
    const api = w.apiFor(w.users.prince);
    const { port } = await loadServerScreen(api, w.campaignId);
    const nine = Array.from({ length: 9 }, (_, i): DraftAction => ({
      uid: `k${i}`, actionId: 'bleed', performer: { kind: 'vampire' }, params: {}, paramLabels: {},
    }));
    const bad = await port.confirm(nine);
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(0);
    await w.resolve();
    const stale = await port.confirm(nine.slice(0, 1));
    expect(stale).toEqual({ ok: false, errors: ['The round has changed: the current round is 2'] });
  });

  it('isNewRound: bara rond och fas räknas', () => {
    const s = { round: 1, phase: 'submission', windowStatus: 'open' as const, deadline: 1, autoResolve: true };
    expect(isNewRound(s, { ...s, windowStatus: 'closed' })).toBe(false);
    expect(isNewRound(s, { ...s, deadline: 2 })).toBe(false);
    expect(isNewRound(s, { ...s, round: 2 })).toBe(true);
    expect(isNewRound(s, { ...s, phase: 'finished' })).toBe(true);
  });
});

describe('Root', () => {
  it('inloggning → skärmen från servern; confirm överlever omladdning; ny rond nollställer', async () => {
    const w = await world();
    const api = w.apiFor(w.users.prince);
    const auth = fakeAuth(null);
    const user = userEvent.setup();
    const { unmount } = render(<Root auth={auth} api={api} />);

    await user.type(await screen.findByLabelText('Email'), 'fel@test');
    await user.type(screen.getByLabelText('Password'), 'x');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong email or password');

    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'prince@test');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    // Startsidan först, inte direkt in i kampanjen.
    await user.click(await screen.findByRole('button', { name: 'Open Test' }));
    expect(await screen.findByText('Actions round 1')).toBeTruthy();
    expect(screen.getByText('Prince Edmund Hale')).toBeTruthy();
    // Vampyrpanelen visar klanens boon och curse.
    const panel = screen.getByRole('region', { name: 'Your vampire' });
    expect(within(panel).getByText('Boon: Necromancers')).toBeTruthy();
    expect(within(panel).getByText('Curse: A cursed kiss')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '+ Add action' }));
    const select = screen.getByRole('combobox', { name: 'Choose action' });
    const bleed = within(select).getAllByRole('option').find((o) => o.textContent?.startsWith('Bleed –'))!;
    await user.selectOptions(select, bleed);
    await user.click(screen.getByRole('button', { name: 'Confirm actions' }));
    expect(await screen.findByText('Actions submitted.')).toBeTruthy();

    // "Omladdning": ny Root med samma inloggning.
    unmount();
    render(<Root auth={auth} api={api} />);
    expect(await screen.findByText('Actions submitted.')).toBeTruthy();
    expect(screen.getAllByTestId('draft-row')[0]!.textContent).toContain('Bleed i North');

    // GM löser ronden; fliken blir synlig igen → ny rond, tom lista.
    await w.resolve();
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(await screen.findByText('Actions round 2')).toBeTruthy();
    await waitFor(() => expect(screen.queryAllByTestId('draft-row')).toHaveLength(0));
    expect(screen.getByRole('button', { name: 'Confirm actions' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Home' }));
    expect(await screen.findByRole('region', { name: 'My vampires' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();

    // Ny inloggning börjar på startsidan, även om kampanjen var öppen förut.
    await user.type(screen.getByLabelText('Email'), 'prince@test');
    await user.type(screen.getByLabelText('Password'), 'x');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('button', { name: 'Open Test' })).toBeTruthy();
  });

  it('GM utan spelare ser kampanjen på startsidan med GM-vyn (G1) och alla chattar, men ingen spelarvy', async () => {
    const w = await world();
    const user = userEvent.setup();
    render(<Root auth={fakeAuth({ id: 'gm', email: 'gm@test' })} api={w.apiFor(w.users.gm)} />);
    expect(await screen.findByRole('button', { name: 'Open GM view of Test' })).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: 'Chats in Test' }));
    expect(screen.queryByRole('button', { name: 'Open Test' })).toBeNull();
    expect(await screen.findByText(/GM view: you see and can write in every chat/)).toBeTruthy();
    // Ask the GM för varje spelare i demon.
    expect(within(screen.getByRole('list', { name: 'Chat list' })).getAllByText(/^Ask the GM: /)).toHaveLength(5);
  });

  it('nytt konto: varning om lösenord, sedan startsidan utan kampanjer', async () => {
    const w = await world();
    const stranger = w.store.addUser('ny@test');
    const user = userEvent.setup();
    render(<Root auth={fakeAuth(null)} api={w.apiFor(stranger)} />);
    await user.click(await screen.findByRole('button', { name: 'Create account' }));
    expect(screen.getByRole('note').textContent).toMatch(/cannot reset/);
    await user.type(screen.getByLabelText('Email'), 'ny@test');
    await user.type(screen.getByLabelText('Password'), 'hemligt12');
    await user.type(screen.getByLabelText('Repeat password'), 'annat123');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The passwords do not match');
    await user.clear(screen.getByLabelText('Repeat password'));
    await user.type(screen.getByLabelText('Repeat password'), 'hemligt12');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/You are not in any campaign yet/)).toBeTruthy();
    expect(await screen.findByText('You have no vampires yet.')).toBeTruthy();
  });

  it('bygger, sparar, ändrar och tar bort en vampyr', async () => {
    const w = await world();
    const stranger = w.store.addUser('ny@test');
    const user = userEvent.setup();
    render(<Root auth={fakeAuth({ id: stranger, email: 'ny@test' })} api={w.apiFor(stranger)} />);
    await user.click(await screen.findByRole('button', { name: '+ New vampire' }));

    const save = () => screen.getByRole('button', { name: 'Save vampire' }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    expect(within(screen.getByRole('list', { name: 'Errors: name' })).getByText('the name must not be empty')).toBeTruthy();

    // Prince Victor (Nosferatu) från motorns tester.
    await user.type(screen.getByLabelText('Name'), 'Prince Victor');
    await user.selectOptions(screen.getByLabelText('Clan'), 'nosferatu');
    await user.selectOptions(screen.getByLabelText('Title'), 'prince');
    // Klanens boon och curse visas när man väljer klan.
    const traits = screen.getByLabelText('Nosferatu boon and curse');
    expect(within(traits).getByText('Boon: Always listening')).toBeTruthy();
    expect(within(traits).getByText('Curse: Monstrous')).toBeTruthy();
    expect(within(traits).getByText('The Move action costs +5 blood.')).toBeTruthy();
    await user.click(screen.getAllByRole('radio')[0]!);
    // Paket 0 = en LV1 Primogen; en enda typ, så ingen typväljare.
    expect(screen.queryByLabelText('Minion 1 type')).toBeNull();
    await user.type(screen.getByLabelText('Minion 1 name'), 'The Elder');
    await user.click(screen.getByRole('checkbox', { name: 'City: +25 Blood flow' }));
    await user.click(screen.getByRole('checkbox', { name: 'City: +2 Intercept' }));
    await user.click(screen.getByRole('checkbox', { name: 'Obfuscate' }));
    await user.click(screen.getByRole('button', { name: '+ EXP purchase' }));
    await user.click(screen.getByRole('button', { name: '+ EXP purchase' }));
    expect(screen.getByText('EXP: 4 of 4 spent')).toBeTruthy();
    expect(save().disabled).toBe(false);
    await user.click(save());

    expect(await screen.findByText('Prince Victor')).toBeTruthy();
    expect((await w.store.getBacklog(stranger))!.backlog.characters['character-1' as never]).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'Victor II');
    await user.click(screen.getByRole('button', { name: 'Save vampire' }));
    expect(await screen.findByText('Victor II')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Remove Victor II' }));
    await user.click(screen.getByRole('button', { name: 'Yes, remove Victor II' }));
    expect(await screen.findByText('You have no vampires yet.')).toBeTruthy();
  });

  it('lobbyn: spelaren väljer en vampyr med GM:s titel, drar tillbaka och bygger en ny', async () => {
    const w = await world();
    const me = w.store.addUser('ny@test');
    const gm = w.apiFor(w.users.gm);
    const api = w.apiFor(me);
    // newId ger alltid camp-1 i world(); lobbyn behöver ett eget id.
    w.store.campaigns.delete('camp-1');
    const { campaignId } = await gm.call({ op: 'gm_create_lobby', name: 'Lobby' });
    await gm.call({ op: 'gm_assign_title', campaignId, email: 'ny@test', title: 'prince' });
    const prince = {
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
    await api.call({ op: 'character_save', build: prince });
    // Fel titel för kampanjen: syns inte bland valen.
    await api.call({
      op: 'character_save',
      build: {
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
      },
    });

    const user = userEvent.setup();
    render(<Root auth={fakeAuth({ id: me, email: 'ny@test' })} api={api} />);
    const lobby = await screen.findByLabelText('Lobby for Lobby');
    expect(await within(lobby).findByText('Prince')).toBeTruthy();
    // Baronen kan inte spela kampanjen; den visas bara under "another title".
    expect(within(lobby).queryByRole('button', { name: 'Play Baron Jack in Lobby' })).toBeNull();
    expect(
      within(within(lobby).getByRole('region', { name: 'Vampires with another title' })).getByText(/Baron Jack/),
    ).toBeTruthy();
    await user.click(within(lobby).getByRole('button', { name: 'Play Prince Victor in Lobby' }));
    expect(await within(lobby).findByText('Prince Victor, Nosferatu', { selector: 'strong' })).toBeTruthy();
    expect((await w.store.getLobby(campaignId))!.lobby.seats.map((s) => s.characterId)).toEqual(['character-1']);
    await user.click(within(lobby).getByRole('button', { name: 'Withdraw' }));
    expect(await within(lobby).findByText('Choose which of your vampires plays this campaign.')).toBeTruthy();
    expect((await w.store.getLobby(campaignId))!.lobby.seats).toEqual([]);

    // Bygg en ny Prince i lobbyn: titeln är låst och den nya vampyren väljs direkt.
    await user.click(within(lobby).getByRole('button', { name: '+ Build a new Prince' }));
    const form = await screen.findByRole('form', { name: 'Build vampire' });
    expect((within(form).getByLabelText('Title') as HTMLSelectElement).disabled).toBe(true);
    await user.type(within(form).getByLabelText('Name'), 'Lady Ann');
    await user.selectOptions(within(form).getByLabelText('Clan'), 'nosferatu');
    await user.click(within(form).getAllByRole('radio')[0]!);
    await user.type(within(form).getByLabelText('Minion 1 name'), 'The Elder');
    await user.click(within(form).getByRole('checkbox', { name: 'City: +25 Blood flow' }));
    await user.click(within(form).getByRole('checkbox', { name: 'City: +2 Intercept' }));
    await user.click(within(form).getByRole('checkbox', { name: 'Obfuscate' }));
    await user.click(within(form).getByRole('button', { name: '+ EXP purchase' }));
    await user.click(within(form).getByRole('button', { name: '+ EXP purchase' }));
    await user.click(within(form).getByRole('button', { name: 'Save vampire' }));
    const again = await screen.findByLabelText('Lobby for Lobby');
    expect(await within(again).findByText('Lady Ann, Nosferatu', { selector: 'strong' })).toBeTruthy();
    expect((await w.store.getLobby(campaignId))!.lobby.seats.map((s) => s.characterId)).toEqual(['character-3']);
    // "My vampires" laddades om med den nya vampyren.
    const mine = screen.getByRole('region', { name: 'My vampires' });
    expect(await within(mine).findByText('Lady Ann')).toBeTruthy();
  });
});
