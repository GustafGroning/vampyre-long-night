/**
 * GM:s uppsättning (P27–P29): kartredigerarens logik och hela flödet mot den
 * riktiga serverlogiken (`handle` + MemoryStore), utan HTTP.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TEST_MAP, type CharacterBuild } from '@vampyre/engine';
import { MemoryStore, handle, type ServerContext } from '@vampyre/server';
import { GmCampaignSetup } from '../src/gm-setup/GmCampaignSetup';
import {
  addCity,
  addFeature,
  addSeaRegion,
  isAdjacent,
  newSetup,
  removeCity,
  setCitySect,
  setPlacement,
  toggleAdjacency,
  toggleSeaRegion,
} from '../src/gm-setup/setupModel';
import { ApiClientError, type ApiClient } from '../src/server/apiClient';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('setupModel', () => {
  it('lägger till, kopplar och tar bort städer', () => {
    let s = newSetup('blank');
    const a = addCity(s, 'Kings Landing', { x: 100, y: 100 });
    s = a.setup;
    const b = addCity(s, 'Kings Landing', { x: 300, y: 100 });
    s = b.setup;
    expect([a.key, b.key]).toEqual(['kings_landing', 'kings_landing_2']);
    s = toggleAdjacency(s, a.key, b.key);
    expect(isAdjacent(s.map, b.key, a.key)).toBe(true);
    s = setPlacement(s, 'user-1', b.key);
    s = removeCity(s, b.key);
    expect(s.map.cities.map((c) => c.key)).toEqual(['kings_landing']);
    expect(s.map.adjacencies).toEqual([]);
    expect(s.placements).toEqual({});
  });

  it('hamn följer havsregioner; sekt och features kan sättas och tas bort', () => {
    let s = newSetup('test');
    s = addSeaRegion(s, 'Irish Sea');
    s = toggleSeaRegion(s, 'east', 'irish_sea');
    expect(s.map.cities.find((c) => c.key === 'east')).toMatchObject({ isPort: true, seaRegions: ['irish_sea'] });
    s = toggleSeaRegion(s, 'east', 'irish_sea');
    expect(s.map.cities.find((c) => c.key === 'east')?.isPort).toBe(false);
    s = setCitySect(s, 'east', 'sabbat');
    expect(s.map.cities.find((c) => c.key === 'east')?.sect).toBe('sabbat');
    s = setCitySect(s, 'east', null);
    expect(s.map.cities.find((c) => c.key === 'east')).not.toHaveProperty('sect');
    s = addFeature(s, 'east', 'problems', { key: 'riots', name: 'Riots', text: 'x' });
    s = addFeature(s, 'east', 'problems', { key: 'riots', name: 'Riots', text: 'y' });
    expect(s.map.cities.find((c) => c.key === 'east')?.problems?.map((f) => f.key)).toEqual(['riots', 'riots_2']);
  });
});

const PRINCE: CharacterBuild = {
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

async function world() {
  const store = new MemoryStore();
  const gm = store.addUser('gm@test', { platformAdmin: true });
  const prince = store.addUser('prince@test');
  store.addUser('baron@test');
  let n = 0;
  const ctx = (userId: string | null): ServerContext => ({
    userId,
    store,
    auth: store,
    now: () => 1_000,
    randomSeed: () => `seed-${++n}`,
    newId: () => 'camp-1',
  });
  const call = (userId: string) => (req: never) => handle(req, ctx(userId));
  const { campaignId } = await handle({ op: 'gm_create_lobby', name: 'Setup test' }, ctx(gm));
  await handle({ op: 'gm_assign_title', campaignId, email: 'prince@test', title: 'prince' }, ctx(gm));
  const saved = await handle({ op: 'character_save', build: PRINCE }, ctx(prince));
  if (!saved.ok) throw new Error('build');
  await handle({ op: 'lobby_choose', campaignId, characterId: saved.characterId }, ctx(prince));
  const api: ApiClient = {
    async call(req) {
      try {
        return (await call(gm)(req as never)) as never;
      } catch (e) {
        const err = e as { status?: number; code?: string; message: string };
        throw new ApiClientError(err.status ?? 500, err.code ?? 'internal', err.message);
      }
    },
  };
  return { store, campaignId, api, users: { gm, prince } };
}

describe('GmCampaignSetup', () => {
  it('GM sparar en karta, placerar vampyren, väljer artefakt och startar', async () => {
    const { api, campaignId, store } = await world();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<GmCampaignSetup api={api} campaignId={campaignId} name="Setup test" onClose={onClose} />);
    await screen.findByRole('heading', { name: 'Set up Setup test' });

    // Testkartan i stället för British Isles; Prince i North gör North Camarilla.
    await user.selectOptions(screen.getByLabelText('Start from'), 'test');
    await user.click(screen.getByRole('button', { name: 'Use this map' }));
    await user.selectOptions(screen.getByLabelText('Starting city for Prince Victor'), 'north');
    await user.click(screen.getByTestId('node-north'));
    expect((screen.getByLabelText('Sect at start') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Follows Prince Victor/)).toBeTruthy();

    // East blir Sabbat med ett problem ur biblioteket.
    await user.click(screen.getByTestId('node-east'));
    await user.selectOptions(screen.getByLabelText('Sect at start'), 'sabbat');
    await user.selectOptions(screen.getByLabelText('Add problem to East'), 'too_many_vampires');
    expect(within(screen.getByRole('region', { name: 'City East' })).getByRole('listitem')).toBeTruthy();

    // GM väljer artefakten själv.
    await user.click(screen.getByRole('button', { name: 'Choose' }));
    await user.selectOptions(screen.getByLabelText('Give an artifact to Prince Victor'), 'black_gloves');

    await user.click(screen.getByRole('button', { name: 'Save setup' }));
    await screen.findByText('Setup saved.');
    await screen.findByText('Everything is ready.');

    await user.click(screen.getByRole('button', { name: 'Start campaign' }));
    await screen.findByText(/The campaign has started/);

    const state = (await store.load(campaignId))!.state;
    expect(Object.keys(state.cities).sort()).toEqual(TEST_MAP.cities.map((c) => c.key).sort());
    expect(state.cities['east' as never]).toMatchObject({ allegiance: 'sabbat' });
    expect(state.cities['north' as never]).toMatchObject({ controllerId: 'player-1' });
    expect(Object.values(state.artifacts).filter((a) => a.holder.kind === 'player').map((a) => a.definition)).toEqual(['black_gloves']);
  });

  it('start är spärrad tills uppsättningen är sparad och komplett', async () => {
    const { api, campaignId } = await world();
    const user = userEvent.setup();
    render(<GmCampaignSetup api={api} campaignId={campaignId} name="Setup test" onClose={() => {}} />);
    await screen.findByRole('heading', { name: 'Set up Setup test' });
    expect((screen.getByRole('button', { name: 'Start campaign' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Save setup' }));
    await screen.findByText(/has no starting location/);
    expect((screen.getByRole('button', { name: 'Start campaign' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Randomize starting cities' }));
    expect((screen.getByLabelText('Starting city for Prince Victor') as HTMLSelectElement).value).not.toBe('');
    await user.click(screen.getByRole('button', { name: 'Save setup' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Start campaign' }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('GM lägger till en spelare och slumpar titlar', async () => {
    const { api, campaignId } = await world();
    const user = userEvent.setup();
    render(<GmCampaignSetup api={api} campaignId={campaignId} name="Setup test" onClose={() => {}} />);
    await screen.findByRole('heading', { name: 'Set up Setup test' });
    await user.type(screen.getByLabelText('Add player by email'), 'baron@test');
    await user.click(screen.getByRole('button', { name: 'Add player' }));
    await screen.findByLabelText('Title for baron@test');
    // Förslaget för 2 spelare: 2 Inner Circle.
    expect((screen.getByRole('button', { name: 'Randomize titles' }) as HTMLButtonElement).disabled).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Randomize titles' }));
    await screen.findByText('Titles randomized.');
    expect((screen.getByLabelText('Title for baron@test') as HTMLSelectElement).value).toBe('inner_circle');
    // Prince fick en annan titel och måste välja om.
    expect(screen.getAllByText('not chosen yet')).toHaveLength(2);
  });
});
