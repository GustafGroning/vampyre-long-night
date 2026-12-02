import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildPlayerView, createDemoRound, DEFAULT_CONTENT, DEMO_PLAYERS, type PlayerView } from '@vampyre/engine';
import { App } from '../src/App';
import { createDemoPort } from '../src/screen/demo';
import type { DraftExtras, PlayerScreenPort } from '../src/screen/model';
import { buildSocietyModel } from '../src/screen/societyModel';

afterEach(cleanup);

function setup() {
  const base = createDemoPort('prince');
  const sent: (DraftExtras | undefined)[] = [];
  const port: PlayerScreenPort = {
    ...base,
    confirm: async (draft, extras) => {
      sent.push(extras);
      return base.confirm(draft, extras);
    },
  };
  const user = userEvent.setup();
  render(<App port={port} />);
  return { user, sent };
}

describe('Vampiric Society-fliken', () => {
  it('visar rondens debatt med alternativ och effekter, och förra rondens resultat', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Vampiric Society' }));
    const tab = screen.getByRole('region', { name: 'Vampiric Society' });
    const current = within(tab).getByRole('article');
    expect(within(current).getByText('Round 2')).toBeTruthy();
    expect(within(current).getAllByRole('list', { name: 'Effects' }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId('vote-count').textContent).toBe('0/2 votes cast');

    const past = within(tab).getByRole('region', { name: 'Earlier debates' });
    expect(within(past).getByText(/A Tithe for the Tower/)).toBeTruthy();
    expect(screen.getByTestId('result-debate-1-barons_pay').textContent).toBe('4 votes');
    expect(screen.getByTestId('result-debate-1-princes_pay').textContent).toBe('3 votes (yours: 2)');
    expect(within(tab).getByText('No effects from earlier debates are in play.')).toBeTruthy();
  });

  it('röster läggs med + och −, begränsas av tillgängliga röster och skickas med Confirm', async () => {
    const { user, sent } = setup();
    await user.click(screen.getByRole('button', { name: 'Vampiric Society' }));
    const plus = screen.getAllByRole('button', { name: /^More votes for/ });
    await user.click(plus[0]!);
    await user.click(plus[0]!);
    expect(screen.getByTestId('vote-count').textContent).toBe('2/2 votes cast');
    expect(plus.every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    await user.click(screen.getAllByRole('button', { name: /^Fewer votes for/ })[0]!);
    await user.click(plus[1]!);
    expect(screen.getByTestId('vote-count').textContent).toBe('2/2 votes cast');

    await user.click(screen.getByRole('button', { name: 'Confirm actions' }));
    const ids = Object.keys(sent[0]!.votes!);
    expect(ids).toHaveLength(2);
    expect(Object.values(sent[0]!.votes!)).toEqual([1, 1]);
    // Inlämnat: rösterna går inte att ändra.
    expect(screen.getAllByRole('button', { name: /^More votes for/ }).every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  });
});

describe('buildSocietyModel', () => {
  it('visar effekter i spel med källa och hur länge de gäller', () => {
    const { state, events } = createDemoRound();
    const view = buildPlayerView(state, DEFAULT_CONTENT, DEMO_PLAYERS.prince, { events });
    const d1 = view.debates.find((d) => d.round === 1)!;
    const withEffects: PlayerView = {
      ...view,
      societyEffects: [
        {
          id: 'effect-9',
          debateId: d1.id,
          debateTitle: d1.title,
          optionName: 'LET THE REBELS PAY!',
          text: 'Move costs Camarilla vampires 10 more blood for 3 rounds, starting next round.',
          startsRound: 2,
          expiresAfterRound: 4,
          cost: { debateId: d1.id, debateTitle: d1.title, optionName: 'x', actionId: 'move', amount: 10, who: {}, intoCities: null, text: '' },
        },
        {
          id: 'effect-10',
          debateId: d1.id,
          debateTitle: d1.title,
          optionName: 'LET THE REBELS PAY!',
          text: 'Permanent thing.',
          startsRound: 3,
          expiresAfterRound: null,
          cost: { debateId: d1.id, debateTitle: d1.title, optionName: 'x', actionId: 'move', amount: 10, who: {}, intoCities: null, text: '' },
        },
      ],
    };
    const m = buildSocietyModel(withEffects);
    expect(m.current!.round).toBe(2);
    expect(m.past.map((d) => d.round)).toEqual([1]);
    expect(m.effects).toEqual([
      expect.objectContaining({ duration: 'Rounds 2–4', active: true, source: 'A Tithe for the Tower (round 1): LET THE REBELS PAY!' }),
      expect.objectContaining({ duration: 'Permanent, from round 3', active: false }),
    ]);
  });
});
