/**
 * Kampanjer utan admin (P32–P37) mot den riktiga serverlogiken (`handle` + MemoryStore):
 * en vanlig spelare skapar en kampanj, bjuder in med en länk, en annan går med
 * efter inloggning, GM gör en medspelare till GM, och GM tar bort kampanjen.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryStore, handle, type ServerContext } from '@vampyre/server';
import { Root } from '../src/Root';
import { ApiClientError, type ApiClient } from '../src/server/apiClient';
import type { AuthClient, AuthUser } from '../src/server/auth';
import { captureInvite, inviteUrl, pendingInvite } from '../src/server/invite';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function world() {
  const store = new MemoryStore();
  const alice = store.addUser('alice@test');
  const bob = store.addUser('bob@test');
  let n = 0;
  const ctx = (userId: string | null): ServerContext => ({
    userId,
    store,
    auth: store,
    now: () => 1_000,
    randomSeed: () => (++n).toString(16).padStart(32, '0'),
    newId: () => `camp-${++n}`,
  });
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
  return { store, apiFor, users: { alice, bob } };
}

function fakeAuth(user: AuthUser | null): AuthClient {
  let current = user;
  const ls = new Set<(u: AuthUser | null) => void>();
  const set = (u: AuthUser | null) => {
    current = u;
    ls.forEach((l) => l(u));
  };
  return {
    currentUser: async () => current,
    accessToken: async () => (current ? 'token' : null),
    signIn: async (email) => (set({ id: email, email }), { error: null }),
    signUp: async (email) => (set({ id: email, email }), { error: null }),
    signOut: async () => set(null),
    onChange: (cb) => {
      ls.add(cb);
      return () => ls.delete(cb);
    },
  };
}

describe('inbjudningslänken i adressen', () => {
  it('sparas och tas bort ur adressfältet', () => {
    window.history.replaceState(null, '', '/?invite=abc123&x=1');
    captureInvite();
    expect(pendingInvite()).toBe('abc123');
    expect(window.location.search).toBe('?x=1');
    expect(inviteUrl('t 1', 'https://example.test/')).toBe('https://example.test/?invite=t%201');
  });
});

describe('kampanjer utan admin', () => {
  it('spelare skapar kampanj, bjuder in, en annan går med efter inloggning, blir GM; kampanjen tas bort', async () => {
    const w = world();
    const user = userEvent.setup();

    // Alice: ny kampanj → hon är GM och hamnar i uppsättningen.
    const first = render(<Root auth={fakeAuth({ id: 'a', email: 'alice@test' })} api={w.apiFor(w.users.alice)} />);
    expect(await screen.findByText(/Create one, or ask a GM for an invite link/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'New campaign' }));
    await user.type(screen.getByLabelText('Campaign name'), 'Night');
    await user.clear(screen.getByLabelText('Max players'));
    await user.type(screen.getByLabelText('Max players'), '6');
    await user.click(screen.getByRole('button', { name: 'Create campaign' }));
    await screen.findByRole('heading', { name: 'Set up Night' });

    // Länken skapas, byts och återkallas.
    await user.click(await screen.findByRole('button', { name: 'Create invite link' }));
    const first1 = (screen.getByLabelText('Invite link') as HTMLInputElement).value;
    expect(first1).toMatch(/\?invite=[0-9a-f]{32}$/);
    await user.click(screen.getByRole('button', { name: 'New link' }));
    const link = (screen.getByLabelText('Invite link') as HTMLInputElement).value;
    expect(link).not.toBe(first1);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    const mine = await screen.findByRole('region', { name: 'My campaigns' });
    expect(within(mine).getByText('Night')).toBeTruthy();
    first.unmount();

    // Bob öppnar länken utloggad, loggar in och går med.
    const token = new URL(link).searchParams.get('invite')!;
    window.history.replaceState(null, '', `/?invite=${token}`);
    captureInvite();
    const second = render(<Root auth={fakeAuth(null)} api={w.apiFor(w.users.bob)} />);
    expect((await screen.findByRole('status')).textContent).toMatch(/invited to a campaign/);
    await user.type(screen.getByLabelText('Email'), 'bob@test');
    await user.type(screen.getByLabelText('Password'), 'whatever1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('You have been invited to Night.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Join Night' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Campaign invite' })).toBeNull());
    expect(pendingInvite()).toBeNull();
    const bobs = screen.getByRole('region', { name: 'My campaigns' });
    expect(await within(bobs).findByText('Night')).toBeTruthy();
    second.unmount();

    // Alice gör Bob till GM, och tar sedan bort kampanjen.
    render(<Root auth={fakeAuth({ id: 'a', email: 'alice@test' })} api={w.apiFor(w.users.alice)} />);
    await user.click(await screen.findByRole('button', { name: 'Set up campaign' }));
    await user.click(await screen.findByRole('button', { name: 'Make bob@test a GM' }));
    const gms = await screen.findByRole('region', { name: 'Game masters' });
    await waitFor(() => expect(within(gms).getAllByRole('listitem').map((li) => li.textContent?.split(' ')[0])).toEqual(['alice@test', 'bob@test']));
    expect((await w.apiFor(w.users.bob).call({ op: 'campaigns' }))[0]).toMatchObject({ role: 'gm' });
    await user.click(screen.getByRole('button', { name: 'Delete Night' }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete Night' }));
    expect(await screen.findByText(/Create one, or ask a GM for an invite link/)).toBeTruthy();
    expect(await w.apiFor(w.users.bob).call({ op: 'campaigns' })).toEqual([]);
  });

  it('en ogiltig länk säger det och kan stängas', async () => {
    const w = world();
    const user = userEvent.setup();
    localStorage.setItem('vampyre-invite', 'f'.repeat(32));
    render(<Root auth={fakeAuth({ id: 'b', email: 'bob@test' })} api={w.apiFor(w.users.bob)} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/not valid/);
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('region', { name: 'Campaign invite' })).toBeNull();
    expect(pendingInvite()).toBeNull();
  });
});
