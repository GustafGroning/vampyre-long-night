/**
 * Lobbyn och "My vampires" mot den riktiga serverlogiken (`handle` + MemoryStore):
 * vampyrer byggda före kampanjen, titeln GM ger och vampyrer med fel titel
 * (Trello "skapa vampyrer innan kampanj").
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CharacterBuild } from '@vampyre/engine';
import { MemoryStore, handle, type ServerContext } from '@vampyre/server';
import { CampaignLobby } from '../src/characters/CampaignLobby';
import { rebuildWithTitle } from '../src/characters/CharacterBuilder';
import { CharacterList } from '../src/characters/CharacterList';
import { ApiClientError, type ApiClient } from '../src/server/apiClient';

afterEach(cleanup);

const BARON_BUILD: CharacterBuild = {
  name: 'Baron Jack',
  concept: 'A dockside agitator',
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

async function world() {
  const store = new MemoryStore();
  const gm = store.addUser('gm@test', { platformAdmin: true });
  const player = store.addUser('player@test');
  let n = 0;
  const ctx = (userId: string): ServerContext => ({
    userId,
    store,
    auth: store,
    now: () => 1_000,
    randomSeed: () => 'seed',
    newId: () => `camp-${++n}`,
  });
  const api = (userId: string): ApiClient => ({
    async call(req) {
      try {
        return (await handle(req as never, ctx(userId))) as never;
      } catch (e) {
        const err = e as { status?: number; code?: string; message: string };
        throw new ApiClientError(err.status ?? 500, err.code ?? 'internal', err.message);
      }
    },
  });
  const { campaignId } = await api(gm).call({ op: 'gm_create_lobby', name: 'Long Night' });
  await api(gm).call({ op: 'gm_assign_title', campaignId, email: 'player@test', title: 'prince' });
  // Spelaren byggde en Baron innan hen fick veta sin titel.
  await api(player).call({ op: 'character_save', build: BARON_BUILD });
  return { api: api(player), campaignId };
}

describe('vampyrer byggda före kampanjen', () => {
  it('rebuildWithTitle behåller namn, koncept och klan och nollställer titelns val', () => {
    const b = rebuildWithTitle(BARON_BUILD, 'archbishop', 'prince');
    expect(b).toMatchObject({ name: 'Baron Jack', concept: 'A dockside agitator', clan: 'brujah', title: 'archbishop', disguise: 'prince' });
    expect(b.masteredDisciplines).toEqual([]);
    expect(b.startingUpgrades).toEqual([]);
    expect(b.expPurchases).toEqual([]);
  });

  it('"My vampires" förklarar att GM ger titeln i kampanjen och visar varje vampyrs titel', async () => {
    const { api } = await world();
    render(<CharacterList api={api} />);
    expect((await screen.findByText(/Baron Jack/)).closest('li')?.textContent).toContain('Baron Jack, Baron (Brujah)');
    expect(screen.getByText(/the GM gives you a title and you choose one of your vampires/)).toBeTruthy();
  });

  it('lobbyn förklarar varför en vampyr med annan titel inte går att välja och bygger en ny baserad på den', async () => {
    const { api, campaignId } = await world();
    const user = userEvent.setup();
    render(
      <CampaignLobby
        api={api}
        campaign={{ campaignId, name: 'Long Night', role: 'player', playerId: null, stage: 'lobby' }}
        refreshKey={0}
        onCharactersChanged={() => {}}
      />,
    );
    expect((await screen.findByText(/None of your vampires is a Prince/)).textContent).toContain(
      'you can only play a vampire with the title the GM gave you',
    );
    const others = await screen.findByRole('region', { name: 'Vampires with another title' });
    expect(within(others).getByText(/Baron Jack, Brujah \(Baron\)/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Play Baron Jack/ })).toBeNull();

    await user.click(within(others).getByRole('button', { name: 'Build a new Prince based on Baron Jack' }));
    const form = await screen.findByRole('form', { name: 'Build vampire' });
    const value = (label: string) => (within(form).getByLabelText(label) as HTMLInputElement).value;
    expect(value('Name')).toBe('Baron Jack');
    expect(value('Concept')).toBe('A dockside agitator');
    expect(value('Clan')).toBe('brujah');
    expect(value('Title')).toBe('prince');
    expect((within(form).getByLabelText('Title') as HTMLSelectElement).disabled).toBe(true);
    // Originalet finns kvar oförändrat.
    await waitFor(async () => {
      const { characters } = await api.call({ op: 'characters' });
      expect(characters.map((c) => [c.build.name, c.build.title])).toEqual([['Baron Jack', 'baron']]);
    });
  });
});
