import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_CONTENT,
  DEMO_PLAYERS,
  cloneJson,
  createDemoGame,
  createDemoRound,
  resolveRound,
  type GameState,
  type Mutable,
  type PlayerId,
  type Submission,
} from '@vampyre/engine';
import { App } from '../src/App';
import { CitiesTab } from '../src/components/CitiesTab';
import { createDemoPort } from '../src/screen/demo';
import { createLocalPort } from '../src/screen/localPort';

afterEach(cleanup);

const v = { kind: 'vampire' } as const;
const sub = (playerId: PlayerId, actions: Submission['actions']): Submission => ({
  playerId,
  actions,
  royalPrivilegesToSpend: 0,
  locked: true,
  updatedAt: 0,
});

/**
 * Molly Finch (untitled) bleedar i North, Prince Edmund Hales stad. Prinsen står
 * i East, så han kan bara få veta det via stadens intercept (gd:115).
 */
function bleedInPrinceCity(opts: { mollyStealth: number; northIntercept: number }) {
  const s = cloneJson(createDemoGame()) as Mutable<GameState>;
  const molly = s.players[DEMO_PLAYERS.untitled]!;
  molly.location = 'north' as typeof molly.location;
  molly.modifiers = [...molly.modifiers, { stat: 'stealth', amount: opts.mollyStealth, source: 'test', expiresAfterRound: null }];
  s.players[DEMO_PLAYERS.prince]!.location = 'east' as typeof molly.location;
  s.cities['north' as keyof typeof s.cities]!.intercept = opts.northIntercept;
  const result = resolveRound(
    s,
    { [DEMO_PLAYERS.untitled]: sub(DEMO_PLAYERS.untitled, [{ actionId: 'bleed', performer: v }]) },
    'cities-test',
    { content: DEFAULT_CONTENT },
  );
  if (result.status !== 'completed') throw new Error('paused');
  const cities = createLocalPort({ state: result.state, events: result.resolution.events, playerId: DEMO_PLAYERS.prince })
    .load().cities;
  const bled = result.resolution.events.find((e) => e.kind === 'bled')!;
  return { cities, north: cities.find((c) => c.id === 'north')!, drained: bled.data!.drained as number };
}

describe('Cities: data', () => {
  it('alla städer med värden, spelarens egna först', () => {
    const cities = createDemoPort('prince').load().cities;
    expect(cities.map((c) => c.id)).toEqual(['north', 'east', 'isle', 'south', 'west']);
    const north = cities[0]!;
    expect(north).toMatchObject({
      name: 'North',
      yours: true,
      controller: { name: 'You', faction: 'camarilla' },
      stats: { stability: { value: 4, max: 5 }, bloodFlow: { value: 100, base: 100, max: null }, intercept: { value: 1 } },
      income: 100,
      port: true,
      adjacent: ['East', 'South', 'West'],
    });
    const east = cities.find((c) => c.id === 'east')!;
    expect(east).toMatchObject({ yours: false, controller: { name: 'Count Viktor Szabo' }, income: null, incomeLastRound: null });
    expect(cities.find((c) => c.id === 'isle')!.controller).toBeNull();
  });

  it('en Bleed sänker stadens blood flow bara den ronden: förra ronden gav mindre, nu är den tillbaka', () => {
    const { state, events } = createDemoRound();
    const bled = events.find((e) => e.kind === 'bled' && e.playerId === DEMO_PLAYERS.prince)!;
    expect(bled.data!.cityId).toBe('north');
    const north = createLocalPort({ state, events, playerId: DEMO_PLAYERS.prince }).load().cities.find((c) => c.id === 'north')!;
    expect(north.incomeLastRound).toBe(100 - (bled.data!.drained as number));
    expect(north.stats.bloodFlow).toEqual({ value: 100, base: 100, max: null });
    expect(north.income).toBe(100);
  });

  it('en contested stad ger ingen inkomst', () => {
    const s = cloneJson(createDemoGame()) as Mutable<GameState>;
    s.cities['north' as keyof typeof s.cities]!.contestants = [{ playerId: DEMO_PLAYERS.baron, sinceRound: 1 }];
    const north = createLocalPort({ state: s, playerId: DEMO_PLAYERS.prince }).load().cities.find((c) => c.id === 'north')!;
    expect(north).toMatchObject({ contested: true, contestants: ['Baron Jack Carver'], income: 0 });
  });

  it('controllern ser aktioner i staden med stealth ≤ stadens intercept', () => {
    const { north, drained } = bleedInPrinceCity({ mollyStealth: 1, northIntercept: 3 });
    expect(north.seenLastRound).toEqual(['Molly Finch: Bleed']);
    expect(north.incomeLastRound).toBe(100 - drained);
  });

  it('controllern ser inte aktioner med högre stealth än stadens intercept', () => {
    const { north, cities } = bleedInPrinceCity({ mollyStealth: 3, northIntercept: 1 });
    expect(north.seenLastRound).toEqual([]);
    for (const c of cities) expect(c.seenLastRound.join(' ')).not.toContain('Molly');
  });

  it('andra spelare utan insyn ser inget i staden', () => {
    const { state, events } = createDemoRound();
    const baronNorth = createLocalPort({ state, events, playerId: DEMO_PLAYERS.baron }).load().cities.find((c) => c.id === 'north')!;
    expect(baronNorth.seenLastRound).toEqual([]);
    expect(baronNorth.incomeLastRound).toBeNull();
  });
});

describe('Cities: fliken och kartan', () => {
  it('fliken listar städerna och visar detaljer vid klick', async () => {
    const user = userEvent.setup();
    render(<CitiesTab cities={createDemoPort('prince').load().cities} />);
    expect(screen.getByTestId('city-income-summary').textContent).toContain('100 Blood');
    await user.click(screen.getByTestId('city-row-north'));
    const details = screen.getByTestId('city-details-north');
    expect(details.textContent).toContain('4 / 5');
    expect(screen.getByTestId('city-income-north').textContent).toContain('100 Blood');
    await user.click(screen.getByTestId('city-row-east'));
    expect(screen.getByTestId('city-details-east').textContent).toContain('Count Viktor Szabo');
    expect(screen.queryByTestId('city-income-east')).toBeNull();
  });

  it('Cities-knappen i menyn öppnar fliken', async () => {
    const user = userEvent.setup();
    render(<App port={createDemoPort('baron')} />);
    await user.click(screen.getByRole('button', { name: 'Cities' }));
    expect(screen.getByRole('region', { name: 'Cities' })).toBeTruthy();
    expect(screen.getByTestId('city-row-west').className).toContain('own');
  });

  it('stadsdialogen på kartan visar stadens värden', async () => {
    const user = userEvent.setup();
    render(<App port={createDemoPort('prince')} />);
    await user.click(screen.getByTestId('city-east'));
    const dialog = screen.getByRole('dialog', { name: 'East' });
    expect(within(dialog).getByText('Stability')).toBeTruthy();
    expect(dialog.textContent).toContain('80');
    expect(dialog.textContent).not.toContain('Lorem ipsum');
  });
});
