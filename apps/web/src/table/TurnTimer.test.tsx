import { newGame, viewFor } from '@fourfold/engine';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TableScreen } from '../screens/TableScreen';
import { TableMenu } from './TableMenu';
import type { OnlineTable, TableGame } from './tableGame';

const claim = vi.fn();
const resign = vi.fn();
const onHome = vi.fn();

function show(changes: Partial<OnlineTable> = {}, waiting = false, seconds: number | null = 60) {
  const online: OnlineTable = {
    gameId: 'g',
    pace: 'live',
    turnEndsAt: seconds === null ? null : Date.now() + seconds * 1000,
    connected: true,
    opponentConnected: true,
    pending: false,
    claim,
    resign,
    rematch: null,
    askRematch: vi.fn(),
    declineRematch: () => Promise.resolve('declined' as const),
    ...changes,
  };
  const game: TableGame = {
    view: viewFor(newGame('timer', waiting ? 1 : 0), 0),
    recent: [],
    opponent: { name: 'Ben', bot: false },
    waiting,
    act: () => null,
    online,
  };
  const rendered = render(<TableScreen game={game} onHome={onHome} />);
  const update = (more: Partial<OnlineTable>) =>
    rendered.rerender(
      <TableScreen game={{ ...game, online: { ...online, ...more } }} onHome={onHome} />,
    );
  return { update };
}

const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const query = (name: string) => screen.queryByRole('button', { name });
const spoken = () => screen.getAllByRole('status').map((status) => status.textContent);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('the time of the turn', () => {
  it('counts the seconds down', () => {
    show();
    expect(screen.getByRole('timer').textContent).toBe('60 s');
    pass(15_000);
    expect(screen.getByRole('timer', { name: '45 seconds left in your turn' })).toBeDefined();
  });

  it('changes its look under 10 seconds and is read out once', () => {
    const line = 'Less than 10 seconds left in your turn.';
    show();
    const calm = screen.getByRole('timer').className;
    pass(50_000);
    expect(screen.getByRole('timer').className).toBe(calm);
    expect(spoken()).not.toContain(line);
    pass(1000);
    expect(screen.getByRole('timer').className).not.toBe(calm);
    expect(spoken()).toContain(line);
    pass(5000);
    expect(spoken()).toContain(line);
  });

  it('says on the own table that you can still play', () => {
    show();
    pass(60_000);
    expect(spoken()).toContain('Your time is over. You can still play.');
    expect(screen.queryByRole('timer')).toBeNull();
    expect(query('End the game')).toBeNull();
  });

  it('lets the other player end the game, and asks once', () => {
    show({}, true);
    pass(59_000);
    expect(query('End the game')).toBeNull();
    pass(1000);
    fireEvent.click(button('End the game'));
    expect(claim).not.toHaveBeenCalled();
    fireEvent.click(button('Keep waiting'));
    fireEvent.click(button('End the game'));
    fireEvent.click(button('End the game'));
    expect(claim).toHaveBeenCalledOnce();
  });

  it('tells a screen reader that the time of the other player is over', () => {
    show({}, true, 1);
    expect(screen.getByRole('timer', { name: '1 second left in the turn of Ben' })).toBeDefined();
    pass(1000);
    expect(spoken()).toContain('The time of Ben is over.');
  });

  it('takes the offer away when a new turn starts', () => {
    const { update } = show({}, true, 0);
    expect(button('End the game')).toBeDefined();
    update({ turnEndsAt: Date.now() + 60_000 });
    expect(query('End the game')).toBeNull();
  });

  it('cannot end the game without a connection', () => {
    show({ connected: false }, true, 0);
    expect(button('End the game').disabled).toBe(true);
  });

  it('shows days and hours in an Anytime game', () => {
    show({ pace: 'relaxed' }, false, 3 * 24 * 60 * 60);
    expect(screen.getByRole('timer').textContent).toBe('3 days left');
    pass(1000);
    expect(screen.getByRole('timer', { name: '2 days 23 hours left in your turn' })).toBeDefined();
  });

  it('does not warn about the last seconds of an Anytime game', () => {
    show({ pace: 'relaxed' }, false, 5);
    expect(screen.getByRole('timer').textContent).toBe('less than 1 minute left');
    expect(spoken()).not.toContain('Less than 10 seconds left in your turn.');
  });

  it('shows no time before the server sends one', () => {
    show({}, false, null);
    expect(screen.queryByRole('timer')).toBeNull();
  });
});

describe('the connection banner', () => {
  it.each([
    [{ connected: false }, 'Connection lost. Reconnecting…'],
    [{ opponentConnected: false }, 'Ben lost the connection.'],
    [{ connected: false, opponentConnected: false }, 'Connection lost. Reconnecting…'],
  ])('shows for %o after 1 second', (changes, text) => {
    const { update } = show(changes);
    pass(999);
    expect(screen.queryByText(text)).toBeNull();
    pass(1);
    expect(screen.getByText(text)).toBeDefined();
    update({ connected: true, opponentConnected: true });
    expect(screen.queryByText(text)).toBeNull();
  });

  it('says nothing about an absent player in an Anytime game', () => {
    const { update } = show({ pace: 'relaxed', opponentConnected: false });
    pass(1000);
    expect(screen.queryByText('Ben lost the connection.')).toBeNull();
    update({ connected: false });
    pass(1000);
    expect(screen.getByText('Connection lost. Reconnecting…')).toBeDefined();
  });

  it('does not show for a loss under 1 second', () => {
    const { update } = show({ connected: false });
    pass(900);
    update({ connected: true });
    pass(900);
    update({ connected: false });
    pass(900);
    expect(screen.queryByText('Connection lost. Reconnecting…')).toBeNull();
  });
});

describe('the menu of the table', () => {
  it('leads home', () => {
    show();
    fireEvent.click(button('Game menu'));
    fireEvent.click(button('Home'));
    expect(onHome).toHaveBeenCalledOnce();
  });

  it('asks once before it resigns', () => {
    show();
    fireEvent.click(button('Game menu'));
    fireEvent.click(button('Resign'));
    expect(screen.getByRole('dialog', { name: 'Resign this game?' })).toBeDefined();
    expect(document.activeElement).toBe(button('Keep playing'));
    fireEvent.click(button('Keep playing'));
    expect(resign).not.toHaveBeenCalled();
    fireEvent.click(button('Game menu'));
    fireEvent.click(button('Resign'));
    fireEvent.click(button('Resign'));
    expect(resign).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes the question with Escape', () => {
    show();
    fireEvent.click(button('Game menu'));
    fireEvent.click(button('Resign'));
    fireEvent.keyDown(button('Keep playing'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button('Game menu'));
  });

  it('closes with a press outside it', () => {
    show();
    fireEvent.click(button('Game menu'));
    fireEvent.pointerDown(button('Home'));
    expect(query('Resign')).not.toBeNull();
    fireEvent.pointerDown(document.body);
    expect(query('Resign')).toBeNull();
  });

  it('keeps the focus on the only control that works in the question', () => {
    const { update } = show();
    fireEvent.click(button('Game menu'));
    fireEvent.click(button('Resign'));
    update({ pending: true });
    fireEvent.keyDown(button('Keep playing'), { key: 'Tab' });
    expect(document.activeElement).toBe(button('Keep playing'));
    expect(fireEvent.keyDown(button('Keep playing'), { key: 'Tab' })).toBe(false);
  });

  it('says in an Anytime game that the game waits', () => {
    show({ pace: 'relaxed' });
    fireEvent.click(button('Game menu'));
    expect(screen.getByText('You can leave, your game waits here.')).toBeDefined();
    expect(screen.queryByText(/You can come back/)).toBeNull();
  });

  it('offers Home, adding the other player and blocking after the end of the game', () => {
    render(
      <TableMenu
        gameId="g"
        opponent="Ben"
        pace="live"
        over
        blocked={false}
        onHome={onHome}
        onResign={resign}
      />,
    );
    fireEvent.click(button('Game menu'));
    expect(button('Home')).toBeDefined();
    expect(query('Resign')).toBeNull();
    expect(screen.queryByText(/You can come back/)).toBeNull();
  });

  it('does not resign while a move cannot be sent', () => {
    show({ pending: true });
    fireEvent.click(button('Game menu'));
    expect(button('Resign').disabled).toBe(true);
  });
});
