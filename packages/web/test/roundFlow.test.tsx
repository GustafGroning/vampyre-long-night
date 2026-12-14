/**
 * Rondens flöde i webben (RT6–RT8): rondraden med deadline på spelarskärmen,
 * startsidans rad per kampanj, rondinställningarna i GM-vyn och lösenordsbyte.
 * Mot den riktiga serverlogiken (`handle` + MemoryStore), utan HTTP.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEMO_PLAYERS } from '@vampyre/engine';
import { MemoryStore, handle, type ServerContext } from '@vampyre/server';
import { Root } from '../src/Root';
import { GmScreen } from '../src/gm/GmScreen';
import { ChangePassword } from '../src/account/ChangePassword';
import { ApiClientError, type ApiClient } from '../src/server/apiClient';
import type { AuthClient, AuthUser } from '../src/server/auth';
import { campaignLine, roundText, timeLeft } from '../src/round/roundText';

const HOUR = 3_600_000;

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

async function world() {
  const store = new MemoryStore();
  const gm = store.addUser('gm@test', { platformAdmin: true });
  const prince = store.addUser('prince@test');
  // Rondraden räknar mot webbläsarens klocka, så servern får samma.
  let clock = Date.now();
  let n = 0;
  const ctx = (userId: string | null): ServerContext => ({
    userId,
    store,
    auth: store,
    now: () => clock,
    randomSeed: () => `seed-${++n}`,
    newId: () => `id-${++n}`,
  });
  const { campaignId } = await handle({ op: 'gm_create_campaign', name: 'Test', demo: true, deadlineHours: 48 }, ctx(gm));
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
  return { store, campaignId, apiFor, users: { gm, prince }, ctx, tick: (ms: number) => (clock += ms) };
}

const auth = (user: AuthUser, extra: Partial<AuthClient> = {}): AuthClient => ({
  currentUser: async () => user,
  accessToken: async () => 'token',
  signIn: async () => ({ error: null }),
  signUp: async () => ({ error: null }),
  signOut: async () => {},
  onChange: () => () => {},
  ...extra,
});

describe('rondens text', () => {
  it('tid kvar', () => {
    expect(timeLeft(30_000)).toBe('less than a minute');
    expect(timeLeft(61 * 60_000)).toBe('1 hour 1 minute');
    expect(timeLeft(2 * 24 * HOUR + 3 * HOUR)).toBe('2 days 3 hours');
    expect(timeLeft(5 * 60_000)).toBe('5 minutes');
  });

  it('lägen', () => {
    const base = { round: 2, maxRounds: 8, phase: 'submission', status: 'open' as const, deadline: 10 * HOUR, autoResolve: true };
    expect(roundText(base, 0).title).toMatch(/^Round 2 of 8: deadline .* \(in 10 hours\)$/);
    expect(roundText(base, 0).detail).toContain('resolves at the deadline');
    expect(roundText({ ...base, autoResolve: false }, 0).detail).toBe('The GM resolves the round after the deadline.');
    expect(roundText(base, 11 * HOUR)).toEqual({ title: 'Round 2 of 8: deadline passed', detail: 'The round is being resolved.' });
    expect(roundText({ ...base, status: 'closed' }, 0).title).toBe('Round 2 of 8: closed');
    expect(roundText({ ...base, phase: 'finished' }, 0).title).toBe('The campaign is over');
    expect(campaignLine({ ...base, submitted: true, locked: false }, 0, true)).toMatch(/Your actions are saved but not locked\.$/);
    expect(campaignLine({ ...base, submitted: false, locked: false }, 0, false)).not.toMatch(/actions/);
  });
});

describe('spelaren', () => {
  it('startsidan visar ronden och deadline; spelarskärmen har rondraden', async () => {
    const w = await world();
    const user = userEvent.setup();
    render(<Root auth={auth({ id: w.users.prince, email: 'prince@test' })} api={w.apiFor(w.users.prince)} />);
    const line = await screen.findByTestId(`campaign-round-${w.campaignId}`);
    expect(line.textContent).toMatch(/^Round 1 of 8: deadline .* \(in (2 days|1 day 23 hours)\)\. You have not submitted actions\.$/);
    await user.click(screen.getByRole('button', { name: 'Open Test' }));
    const banner = await screen.findByRole('status', { name: 'Round' });
    expect(banner.textContent).toMatch(/Round 1 of 8: deadline .*\(in (2 days|1 day 23 hours)\)/);
    expect(banner.textContent).toContain('or earlier if every player has locked their list');
  });

  it('startsidan hämtar kampanjerna igen när man kommer tillbaka', async () => {
    const w = await world();
    const user = userEvent.setup();
    render(<Root auth={auth({ id: w.users.prince, email: 'prince@test' })} api={w.apiFor(w.users.prince)} />);
    await user.click(await screen.findByRole('button', { name: 'Open Test' }));
    await screen.findByRole('status', { name: 'Round' });
    // Under tiden: deadline passerar och ronden löses av klockan.
    w.tick(49 * HOUR);
    await handle({ op: 'round_tick' }, w.ctx(null));
    await user.click(screen.getByRole('button', { name: 'Home' }));
    await waitFor(() => expect(screen.getByTestId(`campaign-round-${w.campaignId}`).textContent).toMatch(/^Round 2 of 8/));
  });
});

describe('GM', () => {
  it('rondinställningarna: stänga av automatisk upplösning och ändra rondlängden', async () => {
    const w = await world();
    const user = userEvent.setup();
    render(<GmScreen api={w.apiFor(w.users.gm)} campaignId={w.campaignId} name="Test" />);
    const card = await screen.findByRole('region', { name: 'Round settings' });
    const box = await within(card).findByRole('checkbox', { name: 'Resolve automatically' });
    expect((box as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/The round resolves automatically at the deadline/)).toBeTruthy();
    await user.click(box);
    const hours = within(card).getByLabelText('Round length in hours');
    await user.clear(hours);
    await user.type(hours, '24');
    await user.click(within(card).getByRole('button', { name: 'Save round settings' }));
    await within(card).findByText('Saved.');
    expect(await w.store.roundSettings(w.campaignId)).toEqual({ autoResolve: false, roundHours: 24 });
  });
});

describe('lösenord', () => {
  it('byter lösenord efter kontroller', async () => {
    const changePassword = vi.fn(async (current: string) => ({ error: current === 'right-one' ? null : 'The current password is wrong' }));
    const user = userEvent.setup();
    render(<ChangePassword auth={auth({ id: 'u', email: 'u@test' }, { changePassword })} />);
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    const form = screen.getByRole('form', { name: 'Change password' });
    await user.type(within(form).getByLabelText('Current password'), 'wrong-one');
    await user.type(within(form).getByLabelText('New password'), 'short');
    await user.type(within(form).getByLabelText('Repeat new password'), 'short');
    await user.click(within(form).getByRole('button', { name: 'Save new password' }));
    expect(screen.getByRole('alert').textContent).toBe('The new password must have at least 8 characters');
    expect(changePassword).not.toHaveBeenCalled();

    await user.clear(within(form).getByLabelText('New password'));
    await user.type(within(form).getByLabelText('New password'), 'long-enough');
    await user.clear(within(form).getByLabelText('Repeat new password'));
    await user.type(within(form).getByLabelText('Repeat new password'), 'long-enough');
    await user.click(within(form).getByRole('button', { name: 'Save new password' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The current password is wrong');

    await user.clear(within(form).getByLabelText('Current password'));
    await user.type(within(form).getByLabelText('Current password'), 'right-one');
    await user.click(within(form).getByRole('button', { name: 'Save new password' }));
    expect((await screen.findByRole('status')).textContent).toBe('Your password is changed.');
    expect(changePassword).toHaveBeenLastCalledWith('right-one', 'long-enough');
  });

  it('visas inte utan stöd i inloggningen', () => {
    const { container } = render(<ChangePassword auth={auth({ id: 'u', email: 'u@test' })} />);
    expect(container.textContent).toBe('');
  });
});
