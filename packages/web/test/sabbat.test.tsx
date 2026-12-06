import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEMO_PLAYERS } from '@vampyre/engine';
import { App } from '../src/App';
import { createDemoPort } from '../src/screen/demo';

afterEach(cleanup);

const bishop = DEMO_PLAYERS.hiddenArchbishop;

describe('Sabbat-baser i vyn', () => {
  it('den dolda Archbishopen ser basen den byggde i East på kartan och i Cities', () => {
    const d = createDemoPort('hiddenArchbishop').load();
    expect(d.map.cities.find((c) => c.id === 'east')!.sabbatBase).toEqual({ level: 1, label: 'Sabbat base Lvl 1' });
    expect(d.cities.find((c) => c.id === 'east')!.sabbatBase).toBe('Sabbat base Lvl 1');
  });

  it('andra ser inte basen som de inte har hittat', () => {
    for (const k of ['prince', 'baron', 'innerCircle', 'untitled'] as const) {
      const d = createDemoPort(k).load();
      expect(d.map.cities.some((c) => c.sabbatBase), k).toBe(false);
      expect(d.cities.some((c) => c.sabbatBase !== null), k).toBe(false);
    }
  });

  it('kartan ritar basen bara för den som vet om den', () => {
    render(<App port={createDemoPort('hiddenArchbishop')} />);
    expect(within(screen.getByTestId('city-east')).getByTestId('sabbat-base').textContent).toContain('1');
    cleanup();
    render(<App port={createDemoPort('prince')} />);
    expect(screen.queryByTestId('sabbat-base')).toBeNull();
  });
});

describe('Sabbat schemes', () => {
  it('bara Sabbat får fördelningen; X+1 extra actions och den egna andelen räknas in i budgeten', () => {
    const port = createDemoPort('hiddenArchbishop');
    const none = port.analyze([], { royalPrivilegesToSpend: 0 });
    expect(none.sabbatScheme).toEqual({ members: [{ id: bishop, name: 'Count Viktor Szabo', you: true }], max: 2, allocated: 0, mine: 0 });
    const two = port.analyze([], { royalPrivilegesToSpend: 0, sabbatScheme: { [bishop]: 2 } });
    expect(two.apTotal).toBe(none.apTotal + 2);
    expect(two.sabbatScheme!.mine).toBe(2);
    const tooMany = port.analyze([], { royalPrivilegesToSpend: 0, sabbatScheme: { [bishop]: 3 } });
    expect(tooMany.canConfirm).toBe(false);
    expect(createDemoPort('prince').analyze([], { royalPrivilegesToSpend: 0 }).sabbatScheme).toBeNull();
  });

  it('panelen: + och − ändrar fördelningen och budgeten; Princen ser ingen kontroll', async () => {
    const user = userEvent.setup();
    render(<App port={createDemoPort('hiddenArchbishop')} />);
    const before = screen.getByTestId('ap-used').textContent;
    await user.click(screen.getByRole('button', { name: 'One more extra action for Count Viktor Szabo' }));
    expect(screen.getByTestId('sabbat-scheme').textContent).toContain('1/2');
    expect(screen.getByTestId('ap-used').textContent).not.toBe(before);
    await user.click(screen.getByRole('button', { name: 'One more extra action for Count Viktor Szabo' }));
    expect((screen.getByRole('button', { name: 'One more extra action for Count Viktor Szabo' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    render(<App port={createDemoPort('prince')} />);
    expect(screen.queryByTestId('sabbat-scheme')).toBeNull();
  });

  it('fördelningen lämnas in med listan', async () => {
    const port = createDemoPort('hiddenArchbishop');
    const res = await port.confirm([], { royalPrivilegesToSpend: 0, sabbatScheme: { [bishop]: 1 } });
    expect(res).toEqual({ ok: true, errors: [] });
  });
});
