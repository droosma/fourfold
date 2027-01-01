import { applyAction, concede, newGame, viewFor } from '@fourfold/engine';
import type { GameState, PlayerIndex } from '@fourfold/engine';
import type { ErrorCode } from '@fourfold/protocol';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { App } from '../App';
import { stubWebSocket } from '../data/test-socket';
import { fakePush } from '../test/fakePush';
import type { FakeSocket } from '../data/test-socket';
import { fakeServer, robin } from '../test/fakeServer';
import { GameScreen } from './GameScreen';

let sockets: FakeSocket[];
const last = () => sockets.at(-1)!;
const onHome = vi.fn();

async function open() {
  render(<GameScreen gameId="abc" onHome={onHome} />);
  await vi.waitFor(() => expect(sockets).toHaveLength(1));
  await act(() => new Promise((done) => setTimeout(done)));
  act(() => {
    last().open();
  });
}

function join() {
  act(() =>
    last().receive({ type: 'joined', seat: 0, gameId: 'abc', pace: 'live', opponentName: null }),
  );
}

function show(state: GameState, seat: PlayerIndex = 0) {
  act(() =>
    last().receive({
      type: 'state',
      view: viewFor(state, seat),
      seats: [
        { name: 'Robin', connected: true },
        { name: 'Ben', connected: true },
      ],
      deadline: null,
      msLeft: null,
    }),
  );
}

function drawn(state: GameState, seat: PlayerIndex): GameState {
  const applied = applyAction(state, seat, { type: 'draw', source: 'pile' });
  if (!applied.ok) throw new Error(applied.error);
  return applied.value.state;
}

const drawButton = () => screen.getByRole('button', { name: /^Draw, / });

beforeEach(() => {
  fakeServer({ 'GET /api/me': () => Response.json(robin) });
  sockets = stubWebSocket();
});

afterEach(() => {
  onHome.mockClear();
  vi.unstubAllGlobals();
});

describe('GameScreen', () => {
  it('closes the notifications of the game that it opens', async () => {
    const { notifications } = fakePush({ shown: ['turn:abc', 'match:abc', 'turn:other'] });
    await open();
    await vi.waitFor(() => expect(notifications[1]!.close).toHaveBeenCalled());
    expect(notifications[0]!.close).toHaveBeenCalled();
    expect(notifications[2]!.close).not.toHaveBeenCalled();
  });

  it('closes the notifications of a left open game when the player returns', async () => {
    const { notifications } = fakePush();
    await open();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    onTestFinished(() => visibility.mockRestore());
    const notification = { tag: 'turn:abc', close: vi.fn() };
    notifications.push(notification);
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(notification.close).not.toHaveBeenCalled();

    visibility.mockReturnValue('visible');
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    await vi.waitFor(() => expect(notification.close).toHaveBeenCalled());
  });

  it('tells the invited player to wait for the maker', async () => {
    await open();
    act(() =>
      last().receive({
        type: 'joined',
        seat: 1,
        gameId: 'abc',
        pace: 'live',
        opponentName: 'Robin',
      }),
    );
    expect(screen.getByRole('status').textContent).toBe('Waiting for the other player…');
    expect(screen.queryByRole('button', { name: 'Cancel game' })).toBeNull();
  });

  it('waits for the other player and then shows the table with their name', async () => {
    await open();
    expect(screen.getByRole('status').textContent).toBe('Opening your game…');
    join();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Waiting for someone');
    expect(screen.getByRole('button', { name: 'Cancel game' })).toBeDefined();
    show(newGame('seed', 0));
    expect(screen.getByRole('button', { name: /^Ben, / })).toBeDefined();
    expect(screen.getByText('Draw 2 cards or play 1')).toBeDefined();
  });

  it('sends one message for a move and shows the new state', async () => {
    const state = newGame('seed', 0);
    await open();
    join();
    show(state);
    fireEvent.click(drawButton());
    fireEvent.click(drawButton());
    expect(last().sent).toEqual([
      { type: 'join' },
      { type: 'act', action: { type: 'draw', source: 'pile' } },
    ]);
    show(drawn(state, 0));
    expect(screen.getByText('Draw 1 more card')).toBeDefined();
  });

  it('shows a move of the other player without a reload', async () => {
    const state = newGame('seed', 1);
    await open();
    join();
    show(state);
    expect(screen.getByText('Ben is playing…')).toBeDefined();
    const after = drawn(state, 1);
    act(() =>
      last().receive({
        type: 'events',
        events: [{ type: 'drew', player: 1, source: 'pile', card: null }],
      }),
    );
    show(after);
    expect(screen.getByText('Ben drew 1 card from the pile.')).toBeDefined();
  });

  it('shows one line for an error of the server and keeps the table', async () => {
    const state = newGame('seed', 0);
    await open();
    join();
    show(state);
    fireEvent.click(drawButton());
    act(() =>
      last().receive({ type: 'error', code: 'not-your-turn', message: 'It is not your turn' }),
    );
    expect(screen.getByText('It is not your turn')).toBeDefined();
    expect(screen.getByText('Draw 2 cards or play 1')).toBeDefined();
    fireEvent.click(drawButton());
    expect(screen.queryByText('It is not your turn')).toBeNull();
    expect(last().sent).toHaveLength(3);
  });

  it('says that a move during a connection loss was not sent', async () => {
    await open();
    join();
    show(newGame('seed', 0));
    act(() => last().drop());
    fireEvent.click(drawButton());
    expect(screen.getByText('Not connected. Your move was not sent.')).toBeDefined();
    expect(last().sent).toEqual([{ type: 'join' }]);
  });

  it('offers a rematch against a person at the end', async () => {
    const state = newGame('seed', 0);
    await open();
    join();
    show({ ...state, result: { scores: [2, 1], winners: [0], reason: 'completed' } });
    expect(screen.getByRole('dialog', { name: 'You win' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Play again' })).toBeDefined();
    expect(document.activeElement?.textContent).toBe('Look at the forests');
  });

  it('shows the result again after a reload', async () => {
    const ended = concede(newGame('seed', 0), 1, 'resign');
    if (!ended.ok) throw new Error(ended.error);
    await open();
    join();
    show(ended.value.state);
    expect(screen.getByRole('dialog', { name: 'You win' })).toBeDefined();
    cleanup();
    sockets.length = 0;
    await open();
    join();
    show(ended.value.state);
    expect(screen.getByRole('dialog', { name: 'You win' })).toBeDefined();
    expect(screen.getByText('Ben resigned')).toBeDefined();
  });

  it.each([
    ['room-full', 'This game already has two players.'],
    ['expired', 'This game is over and no longer there.'],
    ['invite-declined', 'Your friend declined the invite.'],
    ['invite-expired', 'The time of the invite is over.'],
    ['too-many-games', 'You have too many open games. Finish one first.'],
  ] satisfies [ErrorCode, string][])('says why after %s, with a way Home', async (code, text) => {
    await open();
    act(() => last().receive({ type: 'error', code, message: 'No.' }));
    expect(screen.getByRole('alert').textContent).toBe(text);
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(onHome).toHaveBeenCalled();
  });

  it('says that another page took over', async () => {
    await open();
    join();
    act(() => last().drop(4000));
    expect(screen.getByRole('alert').textContent).toBe('This game is open in another page.');
  });

  it('leads a signed-out player to the sign-in and back to this game', async () => {
    fakeServer({ 'GET /api/me': () => new Response(null, { status: 401 }) });
    render(<GameScreen gameId="abc" onHome={onHome} />);
    await vi.waitFor(() => expect(window.location.hash).toBe('#/signin?returnTo=%23%2Fgame%2Fabc'));
    expect(sockets).toHaveLength(0);
  });

  it('leads a player without a chosen name to the sign-in and back', async () => {
    let chosen = false;
    fakeServer({
      'GET /api/me': () => Response.json({ ...robin, nameChosen: chosen }),
      'PATCH /api/me': () => {
        chosen = true;
        return Response.json(robin);
      },
    });
    window.location.hash = '#/game/abc';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    await vi.waitFor(() => expect(window.location.hash).toBe('#/game/abc'));
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
  });

  it('offers to try again when the server is away', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    render(<GameScreen gameId="abc" onHome={onHome} />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Home' })).toBeDefined();
  });
});
