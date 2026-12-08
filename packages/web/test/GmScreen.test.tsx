/**
 * GM-vyn mot den riktiga serverlogiken (`handle` + MemoryStore), utan HTTP:
 * startsidan, granskning med strykning och rättelse, godkännande, historik,
 * schemat i Vampiric Society och att sparka en spelare.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEMO_PLAYERS } from '@vampyre/engine';
import { MemoryStore, handle, type ServerContext } from '@vampyre/server';
import { Root } from '../src/Root';
import { GmScreen } from '../src/gm/GmScreen';
import { ApiClientError, type ApiClient } from '../src/server/apiClient';
import type { AuthClient, AuthUser } from '../src/server/auth';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

async function world() {
  const store = new MemoryStore();
  const gm = store.addUser('gm@test', { platformAdmin: true });
  const prince = store.addUser('prince@test');
  let n = 0;
  const ctx = (userId: string | null): ServerContext => ({
    userId,
    store,
    auth: store,
    now: () => 1_000,
    randomSeed: () => `seed-${++n}`,
    newId: () => `id-${++n}`,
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
  const submit = () =>
    handle(
      {
        op: 'submit',
        campaignId,
        round: 1,
        actions: [{ actionId: 'bleed', performer: { kind: 'vampire' }, key: 'b1' }],
        royalPrivilegesToSpend: 0,
      },
      ctx(prince),
    );
  return { store, campaignId, apiFor, submit, users: { gm, prince } };
}

const auth = (user: AuthUser): AuthClient => ({
  currentUser: async () => user,
  accessToken: async () => 'token',
  signIn: async () => ({ error: null }),
  signUp: async () => ({ error: null }),
  signOut: async () => {},
  onChange: () => () => {},
});

describe('GM-vyn', () => {
  it('startsidan har "Open GM view" för GM, inte för spelare', async () => {
    const w = await world();
    render(<Root auth={auth({ id: w.users.gm, email: 'gm@test' })} api={w.apiFor(w.users.gm)} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Open GM view of Test' }));
    expect(await screen.findByRole('heading', { name: 'Test: GM view' })).toBeTruthy();
    cleanup();
    render(<Root auth={auth({ id: w.users.prince, email: 'prince@test' })} api={w.apiFor(w.users.prince)} />);
    expect(await screen.findByRole('button', { name: 'Open Test' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /GM view/ })).toBeNull();
  });

  it('stäng, stryk, rätta och godkänn ronden; historiken visar den', async () => {
    const w = await world();
    await w.submit();
    const user = userEvent.setup();
    render(<GmScreen api={w.apiFor(w.users.gm)} campaignId={w.campaignId} name="Test" />);

    // Förhandsvisningen av den öppna ronden visar listan.
    const rundown = await screen.findByRole('region', { name: 'Rundown' });
    const princeName = (await w.store.load(w.campaignId))!.state.players[DEMO_PLAYERS.prince]!.name;
    expect(within(rundown).getByRole('region', { name: `Actions of ${princeName}` }).textContent).toContain('Bleed');
    expect(screen.queryByRole('button', { name: /Strike/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Close for review' }));
    await user.click(await screen.findByRole('button', { name: `Strike ${princeName} action 1` }));
    await screen.findByRole('button', { name: `Restore ${princeName} action 1` });
    expect((await w.store.load(w.campaignId))!.round.review?.struck).toEqual([`${DEMO_PLAYERS.prince}#0`]);

    // Rättelse: +2 VP med anteckning.
    const form = screen.getByRole('form', { name: 'Add a correction' });
    await user.selectOptions(within(form).getByLabelText('Correction'), 'vp');
    await user.selectOptions(within(form).getByLabelText('Vampire'), DEMO_PLAYERS.prince);
    await user.clear(within(form).getByLabelText('Change (+/−)'));
    await user.type(within(form).getByLabelText('Change (+/−)'), '2');
    await user.type(within(form).getByLabelText('Note to the player'), 'Nice speech');
    await user.click(within(form).getByRole('button', { name: 'Add correction' }));
    expect(await screen.findByText(new RegExp(`${princeName}: \\+2 VP`))).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Approve round 1' }));
    await user.click(screen.getByRole('button', { name: 'Yes, approve' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: /Round 2 of/ })).toBeTruthy());
    const state = (await w.store.load(w.campaignId))!.state;
    expect(state.round).toBe(2);
    expect(state.players[DEMO_PLAYERS.prince]!.vpLedger.some((e) => e.rule === 'gm' && e.amount === 2)).toBe(true);

    await user.click(screen.getByRole('button', { name: 'History' }));
    const hist = await screen.findByRole('region', { name: `Actions of ${princeName}` });
    expect(hist.textContent).toContain('Struck by the GM');
  });

  it('schemalägger en debatt ur biblioteket och skriver en egen', async () => {
    const w = await world();
    const user = userEvent.setup();
    render(<GmScreen api={w.apiFor(w.users.gm)} campaignId={w.campaignId} name="Test" />);
    await user.click(await screen.findByRole('button', { name: 'Vampiric Society' }));
    const sched = await screen.findByRole('region', { name: 'Schedule debates' });
    await user.selectOptions(within(sched).getByLabelText('Round'), '2');
    await user.selectOptions(within(sched).getByLabelText('From the library'), 'tithe_for_the_tower');
    await user.click(within(sched).getByRole('button', { name: 'Use for round 2' }));
    await waitFor(() => expect(within(sched).getByText('Round 2: A Tithe for the Tower')).toBeTruthy());

    await user.selectOptions(within(sched).getByLabelText('Round'), '3');
    await user.click(within(sched).getByRole('button', { name: 'Write a debate' }));
    const form = within(sched).getByRole('form', { name: 'Write a debate' });
    await user.type(within(form).getByLabelText('Title'), 'Blood Tax');
    await user.click(within(form).getAllByRole('button', { name: 'Add effect' })[0]!);
    await user.click(within(form).getByRole('button', { name: 'Save debate' }));
    await waitFor(() => expect(within(sched).getByText('Round 3: Blood Tax (written by the GM)')).toBeTruthy());
    const state = (await w.store.load(w.campaignId))!.state;
    expect(state.debateSchedule?.['3']?.options[0]?.effects).toEqual([{ kind: 'blood', amount: -10, who: {} }]);
  });

  it('sparkar en spelare med två klick', async () => {
    const w = await world();
    const user = userEvent.setup();
    render(<GmScreen api={w.apiFor(w.users.gm)} campaignId={w.campaignId} name="Test" />);
    await user.click(await screen.findByRole('button', { name: 'Players and cities' }));
    await user.click(await screen.findByRole('button', { name: 'Kick' }));
    await user.click(screen.getByRole('button', { name: 'Yes, kick' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Kick' })).toBeNull());
    expect(await w.store.membership(w.campaignId, w.users.prince)).toBeNull();
    expect(screen.getAllByRole('form', { name: /Give .* to a player/ }).length).toBeGreaterThan(0);
  });
});
