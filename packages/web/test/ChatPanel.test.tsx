/**
 * Chattarna mot den riktiga serverlogiken (`handle` + MemoryStore), utan HTTP:
 * spelare skapar en chatt och skriver, dubbletter öppnar den befintliga,
 * GM ser allt och öppnar och avslutar combat-chattar.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEMO_PLAYERS } from '@vampyre/engine';
import { MemoryStore, handle, type ServerContext } from '@vampyre/server';
import { ChatPanel, GM_READS_ALL } from '../src/chat/ChatPanel';
import { createChatPort } from '../src/chat/chatPort';
import { ApiClientError, type ApiClient } from '../src/server/apiClient';
import { App } from '../src/App';
import { createDemoPort } from '../src/screen/demo';

afterEach(cleanup);

async function world() {
  const store = new MemoryStore();
  const gm = store.addUser('gm@test', { platformAdmin: true });
  const prince = store.addUser('prince@test');
  const baron = store.addUser('baron@test');
  let n = 0;
  let clock = 1_000_000;
  const ctx = (userId: string | null): ServerContext => ({
    userId,
    store,
    auth: store,
    now: () => (clock += 1000),
    randomSeed: () => 'seed',
    newId: () => `id-${++n}`,
  });
  const { campaignId } = await handle({ op: 'gm_create_campaign', name: 'Test', demo: true }, ctx(gm));
  await handle({ op: 'gm_assign', campaignId, email: 'prince@test', role: 'player', playerId: DEMO_PLAYERS.prince }, ctx(gm));
  await handle({ op: 'gm_assign', campaignId, email: 'baron@test', role: 'player', playerId: DEMO_PLAYERS.baron }, ctx(gm));
  const apiFor = (userId: string): ApiClient => ({
    async call(req) {
      try {
        return (await handle(req as never, ctx(userId))) as never;
      } catch (e) {
        const err = e as { status?: number; code?: string; message: string };
        throw new ApiClientError(err.status ?? 500, err.code ?? 'internal', err.message);
      }
    },
  });
  const panel = (userId: string) => <ChatPanel port={createChatPort(apiFor(userId), campaignId)} campaignId={campaignId} pollMs={60_000} />;
  const names = (await handle({ op: 'chat_channels', campaignId }, ctx(gm))).players;
  const name = (id: string) => names.find((p) => p.playerId === id)!.name;
  return { store, campaignId, panel, users: { gm, prince, baron }, name };
}

describe('chattar i gränssnittet', () => {
  it('spelare skapar en chatt, skriver, och den andra ser den; dubblett öppnar den befintliga', async () => {
    const w = await world();
    const user = userEvent.setup();
    const { unmount } = render(w.panel(w.users.prince));
    expect(await screen.findByText(GM_READS_ALL)).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Chat list' });
    expect(within(list).getByText('Ask the GM')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'New chat' }));
    const form = screen.getByRole('form', { name: 'New chat' });
    expect(within(form).queryByLabelText(w.name(DEMO_PLAYERS.prince))).toBeNull(); // själv räknas alltid med
    expect(within(form).getByRole('button', { name: 'Create chat' })).toHaveProperty('disabled', true);
    await user.click(within(form).getByLabelText(w.name(DEMO_PLAYERS.baron)));
    await user.click(within(form).getByRole('button', { name: 'Create chat' }));

    await user.type(await screen.findByLabelText('Message'), 'Meet me in London.{Enter}');
    expect(await screen.findByText('Meet me in London.')).toBeTruthy();
    unmount();

    render(w.panel(w.users.baron));
    const item = await screen.findByRole('button', { name: new RegExp(`^${w.name(DEMO_PLAYERS.prince)}`) });
    expect(within(item).getByLabelText('1 unread')).toBeTruthy();
    await user.click(item);
    expect(await screen.findByText('Meet me in London.')).toBeTruthy();

    // Samma grupp igen: den befintliga öppnas.
    await user.click(screen.getByRole('button', { name: 'New chat' }));
    await user.click(within(screen.getByRole('form', { name: 'New chat' })).getByLabelText(w.name(DEMO_PLAYERS.prince)));
    await user.click(screen.getByRole('button', { name: 'Create chat' }));
    expect(await screen.findByText(/already exists, so it was opened instead/)).toBeTruthy();
    expect(await screen.findByText('Meet me in London.')).toBeTruthy();
  });

  it('GM ser spelarnas chatt, skriver i den, och öppnar och avslutar en combat-chatt', async () => {
    const w = await world();
    const user = userEvent.setup();
    const prince = render(w.panel(w.users.prince));
    await user.click(await screen.findByRole('button', { name: 'New chat' }));
    await user.click(screen.getByLabelText(w.name(DEMO_PLAYERS.baron)));
    await user.click(screen.getByRole('button', { name: 'Create chat' }));
    await user.type(await screen.findByLabelText('Message'), 'secret{Enter}');
    await screen.findByText('secret');
    prince.unmount();

    render(w.panel(w.users.gm));
    expect(await screen.findByText(/GM view/)).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: new RegExp(`^${w.name(DEMO_PLAYERS.prince)}, ${w.name(DEMO_PLAYERS.baron)}|^${w.name(DEMO_PLAYERS.baron)}, ${w.name(DEMO_PLAYERS.prince)}`) }));
    expect(await screen.findByText('secret')).toBeTruthy();
    await user.type(screen.getByLabelText('Message'), 'The GM sees this.{Enter}');
    expect(await screen.findByText('GM (you)')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'New chat' }));
    const form = screen.getByRole('form', { name: 'New chat' });
    await user.click(within(form).getByLabelText(w.name(DEMO_PLAYERS.prince)));
    await user.click(within(form).getByLabelText(w.name(DEMO_PLAYERS.baron)));
    await user.click(within(form).getByLabelText(/Combat chat/));
    await user.click(within(form).getByRole('button', { name: 'Create chat' }));
    await user.click(await screen.findByRole('button', { name: 'End combat chat' }));
    expect(await screen.findByText(/This chat has ended/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText('Message')).toBeNull());
  });

  it('demoläget har ingen chatt', async () => {
    const user = userEvent.setup();
    render(<App port={createDemoPort('prince')} />);
    await user.click(screen.getByRole('button', { name: 'Chat' }));
    expect(screen.getByText('Chats work in a server game, not in demo mode.')).toBeTruthy();
  });
});
