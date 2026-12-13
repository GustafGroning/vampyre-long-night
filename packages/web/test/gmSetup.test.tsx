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
  mapFileContent,
  parseMapFile,
  record,
  redo,
  setCitySect,
  setPlacement,
  startHistory,
  toggleAdjacency,
  toggleSeaRegion,
  undo,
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

describe('Undo/Redo och kartfiler (P30–P31)', () => {
  it('historiken ångrar, gör om och slår ihop steg med samma merge-nyckel', () => {
    let h = startHistory(1);
    h = record(h, 2);
    h = record(h, 3, 'drag:a');
    h = record(h, 4, 'drag:a');
    h = record(h, 5, 'drag:b');
    expect(h.past).toEqual([1, 2, 4]);
    h = undo(h);
    expect(h.present).toBe(4);
    h = undo(undo(h));
    expect(h.present).toBe(1);
    expect(undo(h)).toBe(h);
    h = redo(h);
    expect(h.present).toBe(2);
    // En ny ändring efter Undo kastar det som kunde göras om, och slås inte ihop med steget före Undo.
    h = record(h, 9, 'drag:b');
    expect(h.future).toEqual([]);
    expect(h.past).toEqual([1, 2]);
    expect(redo(h)).toBe(h);
  });

  it('historiken har ett tak', () => {
    let h = startHistory(0);
    for (let i = 1; i <= 150; i++) h = record(h, i);
    expect(h.past).toHaveLength(100);
    expect(h.past[0]).toBe(50);
  });

  it('kartfilen går fram och tillbaka; trasiga filer ger ett fel', () => {
    const map = addCity(newSetup('test'), 'Leeds', { x: 10, y: 20 }).setup.map;
    const back = parseMapFile(mapFileContent(map));
    expect(back).toEqual({ ok: true, map });
    // En bar MapTemplate går också; städer utan position läggs ut.
    const bare = parseMapFile(JSON.stringify({ ...map, cities: map.cities.map(({ position: _p, ...c }) => c) }));
    expect(bare.ok && bare.map.cities.every((c) => c.position)).toBe(true);
    expect(parseMapFile('nope')).toMatchObject({ ok: false, error: /not JSON/ });
    expect(parseMapFile('{"cities":[]}')).toMatchObject({ ok: false });
    expect(parseMapFile(JSON.stringify({ ...map, adjacencies: [['north', 'atlantis']] }))).toMatchObject({ ok: false, error: /not on the map/ });
    expect(parseMapFile(JSON.stringify({ ...map, cities: [...map.cities, map.cities[0]] }))).toMatchObject({ ok: false, error: /Two cities/ });
    expect(parseMapFile(JSON.stringify({ ...map, cities: [{ ...map.cities[0], stability: 'x' }] }))).toMatchObject({ ok: false, error: /City number 1/ });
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

async function world(opts: { earlier?: boolean } = {}) {
  const store = new MemoryStore();
  const gm = store.addUser('gm@test', { platformAdmin: true });
  const prince = store.addUser('prince@test');
  store.addUser('baron@test');
  let n = 0;
  let ids = 0;
  const ctx = (userId: string | null): ServerContext => ({
    userId,
    store,
    auth: store,
    now: () => 1_000,
    randomSeed: () => `seed-${++n}`,
    newId: () => `camp-${++ids}`,
  });
  const call = (userId: string) => (req: never) => handle(req, ctx(userId));
  if (opts.earlier) {
    // En tidigare kampanj där GM sparat en egen karta.
    const old = await handle({ op: 'gm_create_lobby', name: 'Autumn game' }, ctx(gm));
    const map = { ...newSetup('test').map, key: 'custom', name: 'Five towns' };
    await handle({ op: 'gm_setup_save', campaignId: old.campaignId, setup: { map, placements: {}, artifacts: {} } }, ctx(gm));
  }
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
    await user.selectOptions(screen.getByLabelText('Start from'), 'base:test');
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

  it('Undo och Redo: en borttagen stad kommer tillbaka, även med tangentbordet', async () => {
    const { api, campaignId } = await world();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    render(<GmCampaignSetup api={api} campaignId={campaignId} name="Setup test" onClose={() => {}} />);
    await screen.findByRole('heading', { name: 'Set up Setup test' });
    const undoButton = () => screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement;
    const redoButton = () => screen.getByRole('button', { name: 'Redo' }) as HTMLButtonElement;
    expect(undoButton().disabled).toBe(true);

    await user.click(screen.getByTestId('node-london'));
    await user.click(screen.getByRole('button', { name: 'Remove London' }));
    expect(screen.queryByTestId('node-london')).toBeNull();
    await user.click(undoButton());
    expect(screen.getByTestId('node-london')).toBeTruthy();
    expect(redoButton().disabled).toBe(false);
    await user.click(redoButton());
    expect(screen.queryByTestId('node-london')).toBeNull();

    // Ctrl+Z utanför textfält ångrar; att skriva ett namn blir ett steg.
    await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByTestId('node-london')).toBeTruthy();
    await user.click(screen.getByTestId('node-london'));
    const name = screen.getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Londinium');
    expect(screen.getByRole('heading', { name: 'Londinium' })).toBeTruthy();
    await user.click(undoButton());
    expect(screen.getByRole('heading', { name: 'London' })).toBeTruthy();

    // Hela namnbytet var ett steg. Historiken ligger kvar efter sparning.
    expect(undoButton().disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Save setup' }));
    await screen.findByText('Setup saved.');
    await user.click(redoButton());
    expect(screen.getByRole('heading', { name: 'Londinium' })).toBeTruthy();
  });

  it('GM börjar från kartan i en tidigare kampanj; startstäderna rensas', async () => {
    const { api, campaignId } = await world({ earlier: true });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    render(<GmCampaignSetup api={api} campaignId={campaignId} name="Setup test" onClose={() => {}} />);
    await screen.findByRole('heading', { name: 'Set up Setup test' });
    await user.selectOptions(screen.getByLabelText('Starting city for Prince Victor'), 'london');
    const option = await screen.findByRole('option', { name: 'Autumn game: Five towns (5 cities)' });
    await user.selectOptions(screen.getByLabelText('Start from'), option);
    await user.click(screen.getByRole('button', { name: 'Use this map' }));
    expect(screen.getByTestId('node-north')).toBeTruthy();
    expect(screen.queryByTestId('node-london')).toBeNull();
    expect((screen.getByLabelText('Starting city for Prince Victor') as HTMLSelectElement).value).toBe('');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByTestId('node-london')).toBeTruthy();
  });

  it('GM laddar en karta från fil; en trasig fil ger ett fel', async () => {
    const { api, campaignId } = await world();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup({ applyAccept: false });
    render(<GmCampaignSetup api={api} campaignId={campaignId} name="Setup test" onClose={() => {}} />);
    await screen.findByRole('heading', { name: 'Set up Setup test' });
    const input = screen.getByLabelText('Map file');
    await user.upload(input, new File(['{oops'], 'broken.json', { type: 'application/json' }));
    await screen.findByText(/not a map file/);
    const map = { ...newSetup('test').map, name: 'From a file' };
    await user.upload(input, new File([mapFileContent(map)], 'five.map.json', { type: 'application/json' }));
    await waitFor(() => expect(screen.getByTestId('node-north')).toBeTruthy());
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
