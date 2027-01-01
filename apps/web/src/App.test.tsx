import { newGame } from '@fourfold/engine';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { App } from './App';
import { stubWebSocket } from './data/test-socket';
import { loadGame, saveGame } from './game/savedGame';
import { fakeServer, robin } from './test/fakeServer';

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('App', () => {
  it.each([
    ['', 'Fourfold'],
    ['#/', 'Fourfold'],
    ['#/bot', 'Game'],
    ['#/rules', 'How to play'],
    ['#/games', 'My games'],
    ['#/friends', 'Friends'],
    ['#/profile', 'Profile'],
    ['#/nowhere', 'Fourfold'],
  ])('shows for the hash "%s" the screen %s', async (hash, title) => {
    window.location.hash = hash;
    render(<App />);
    expect(await heading(title)).toBeDefined();
  });

  it.each(['#/game', '#/game/'])('leads from %s to the bot game', async (hash) => {
    window.location.hash = hash;
    render(<App />);
    expect(await heading('Game')).toBeDefined();
    await waitFor(() => expect(window.location.hash).toBe('#/bot'));
  });

  it('opens the online game at #/game/<id>', async () => {
    fakeServer({ 'GET /api/me': () => Response.json(robin) });
    const sockets = stubWebSocket();
    onTestFinished(() => void vi.unstubAllGlobals());
    window.location.hash = '#/game/abc';
    render(<App />);
    expect(await screen.findByText('Opening your game…')).toBeDefined();
    await waitFor(() => expect(sockets).toHaveLength(1));
    expect(sockets[0]!.url).toMatch(/\/api\/games\/abc$/);
  });

  it('opens an old saved bot game at #/bot', async () => {
    const state = newGame('old', 0);
    saveGame({ version: 1, level: 'hard', state });
    render(<App />);
    press('Continue');
    expect(await heading('Game')).toBeDefined();
    expect(window.location.hash).toBe('#/bot');
    expect(loadGame()?.state).toEqual(state);
  });

  it.each([
    ['Play against the bot', 'Game', '#/bot', 'Home'],
    ['How to play', 'How to play', '#/rules', 'Back'],
    ['Profile', 'Profile', '#/profile', 'Home'],
  ])('goes from "%s" to the page %s and back', async (action, title, hash, back) => {
    render(<App />);
    press(action);
    expect(await heading(title)).toBeDefined();
    expect(window.location.hash).toBe(hash);
    press(back);
    expect(await heading('Fourfold')).toBeDefined();
  });

  it('plays Home and a bot game without a call to the server', async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError('offline')));
    vi.stubGlobal('fetch', fetch);
    onTestFinished(() => void vi.unstubAllGlobals());
    render(<App />);
    press('Play against the bot');
    expect(await heading('Game')).toBeDefined();
    press('Home');
    expect(await heading('Fourfold')).toBeDefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('opens the sign-in with a route to come back to, and leads Home', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    onTestFinished(() => void vi.unstubAllGlobals());
    window.location.hash = '#/signin?returnTo=%23%2Fgame';
    render(<App />);
    expect(await heading('Sign in')).toBeDefined();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeDefined();
    press('Home');
    expect(await heading('Fourfold')).toBeDefined();
  });

  it('shows the sign-in for a signed-out profile and comes back', async () => {
    let signedIn = false;
    fakeServer({
      'GET /api/auth/config': () => Response.json({ dev: true, google: true }),
      'GET /api/me': () => (signedIn ? Response.json(robin) : new Response(null, { status: 401 })),
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
      sessionStorage.clear();
    });
    window.location.hash = '#/profile';
    render(<App />);
    expect(await heading('Sign in')).toBeDefined();
    signedIn = true;
    fireEvent.click(await screen.findByRole('button', { name: 'Play as Ana' }));
    expect(await heading('Profile')).toBeDefined();
    expect(window.location.hash).toBe('#/profile');
  });

  it('plays again at the same level with a new game', async () => {
    render(<App />);
    press('Hard');
    press('Play against the bot');
    await heading('Game');
    const { state, level } = loadGame()!;
    saveGame({
      version: 1,
      level,
      state: { ...state, result: { scores: [0, 0], winners: [0], reason: 'completed' } },
    });
    press('Home');
    await heading('Fourfold');
    press('Continue');
    await heading('Game');
    vi.spyOn(Date, 'now').mockReturnValue(42);
    onTestFinished(() => void vi.restoreAllMocks());
    press('Play again');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(loadGame()).toMatchObject({ level: 'hard', state: { seed: '42', result: null } });
  });

  it('continues the same game after a visit of the home screen', async () => {
    render(<App />);
    press('Play against the bot');
    await heading('Game');
    const saved = loadGame();
    press('Home');
    await heading('Fourfold');
    press('Continue');
    await heading('Game');
    expect(loadGame()).toEqual(saved);
  });
});
