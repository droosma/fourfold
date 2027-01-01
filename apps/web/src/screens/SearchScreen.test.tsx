import { newGame, viewFor } from '@fourfold/engine';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { FakeSocket, stubWebSocket } from '../data/test-socket';
import { loadGame, saveGame } from '../game/savedGame';
import { fakeServer, robin } from '../test/fakeServer';

let sockets: FakeSocket[];

const say = (message: object) => act(async () => sockets.at(-1)!.frame(JSON.stringify(message)));
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const has = (name: string) => screen.queryByRole('button', { name }) !== null;

async function searching() {
  fakeServer({ 'GET /api/me': () => Response.json(robin) });
  sockets = stubWebSocket();
  window.location.hash = '#/search';
  const view = render(<App />);
  await waitFor(() => expect(sockets).toHaveLength(1));
  await act(async () => sockets[0]!.open());
  await say({ type: 'searching', waitedMs: 5000 });
  return view;
}

async function nobody() {
  await say({ type: 'searching', waitedMs: 60_000 });
  await say({ type: 'nobody' });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the search for a live game', () => {
  it('shows the time waited, and stops on Stop', async () => {
    await searching();
    expect(screen.getByRole('timer').textContent).toBe('0:05');
    expect(has('Play against the bot')).toBe(false);

    press('Stop');

    await screen.findByRole('heading', { name: 'Fourfold' });
    expect(window.location.hash).toBe('#/');
    expect(sockets[0]!.readyState).toBe(3);
  });

  it('stops when the player leaves the page', async () => {
    const view = await searching();

    view.unmount();

    expect(sockets[0]!.readyState).toBe(3);
  });

  it('keeps looking behind the choice, and a match then still opens the game', async () => {
    await searching();
    await nobody();
    expect(screen.getByRole('timer').textContent).toBe('1:00');

    press('Keep looking');
    expect(has('Play against the bot')).toBe(false);
    await say({ type: 'matched', gameId: 'g1' });
    act(() => {
      sockets.at(-1)!.open();
      sockets.at(-1)!.receive({
        type: 'state',
        view: viewFor(newGame('live', 0), 0),
        seats: [
          { name: 'Robin', connected: true },
          { name: 'Ben', connected: true },
        ],
        deadline: 0,
        msLeft: 60_000,
      });
    });

    await waitFor(() => expect(window.location.hash).toBe('#/game/g1'));
  });

  it('continues a saved bot game when the player chooses the bot', async () => {
    const state = newGame('saved', 0);
    saveGame({ version: 1, level: 'hard', state });
    await searching();
    await nobody();

    press('Play against the bot');

    await screen.findByRole('heading', { name: 'Game' });
    expect(window.location.hash).toBe('#/bot');
    expect(loadGame()?.state).toEqual(state);
    expect(sockets[0]!.readyState).toBe(3);
  });

  it('starts a bot game when there is no saved one', async () => {
    await searching();
    await nobody();

    press('Play against the bot');

    await screen.findByRole('heading', { name: 'Game' });
    await waitFor(() => expect(loadGame()?.state.result).toBeNull());
    expect(sockets[0]!.readyState).toBe(3);
  });

  it('starts a new bot game when the saved one is over', async () => {
    const state = newGame('over', 0);
    const result = { winner: 0, reason: 'resign', scores: [0, 0] } as never;
    saveGame({ version: 1, level: 'hard', state: { ...state, result } });
    await searching();
    await nobody();

    press('Play against the bot');

    await screen.findByRole('heading', { name: 'Game' });
    await waitFor(() => expect(loadGame()?.state.result).toBeNull());
  });

  it('says why the search ended, and searches again', async () => {
    await searching();

    await say({ type: 'refused', code: 'unavailable' });
    expect(screen.getByRole('alert').textContent).toBe('Could not search. Try again.');
    press('Search again');

    await waitFor(() => expect(sockets).toHaveLength(2));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers no new search at the limit of open games', async () => {
    await searching();

    await say({ type: 'refused', code: 'too-many-games' });

    expect(has('Search again')).toBe(false);
    expect(has('Home')).toBe(true);
  });

  it('asks a signed-out player to sign in first', async () => {
    fakeServer({ 'GET /api/me': () => new Response(null, { status: 401 }) });
    sockets = stubWebSocket();
    window.location.hash = '#/search';

    render(<App />);

    await waitFor(() => expect(window.location.hash).toBe('#/signin?returnTo=%23%2Fsearch'));
    expect(sockets).toHaveLength(0);
  });
});
