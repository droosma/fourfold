import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { stubWebSocket } from '../data/test-socket';
import type { FakeSocket } from '../data/test-socket';
import { fakeServer, robin } from '../test/fakeServer';

let sockets: FakeSocket[];
const writeText = vi.fn(() => Promise.resolve());
const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const made = () => Response.json({ gameId: 'abc' }, { status: 201 });
const signedIn = () => Response.json(robin);
const signedOut = () => new Response(null, { status: 401 });
const noGames = () => Response.json({ open: [] });

async function joinAsMaker() {
  await waitFor(() => expect(sockets).toHaveLength(1));
  sockets[0]!.open();
  sockets[0]!.receive({ type: 'joined', seat: 0, gameId: 'abc', pace: 'live', opponentName: null });
}

beforeEach(() => {
  sockets = stubWebSocket();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});

afterEach(() => {
  writeText.mockClear();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('play with someone', () => {
  it('gets from Home to the link in one tap and copies it', async () => {
    fakeServer({ 'GET /api/me': signedIn, 'POST /api/games': made });
    render(<App />);
    await press('Play with someone');
    await joinAsMaker();

    const link = `${location.origin}/#/game/abc?invite=1`;
    expect(await screen.findByText(link)).toBeDefined();
    await press('Copy the link');
    expect(await screen.findByText('Link copied')).toBeDefined();
    expect(writeText).toHaveBeenCalledWith(link);
  });

  it('shows the time that is left of the link', async () => {
    fakeServer({ 'GET /api/me': signedIn });
    window.location.hash = '#/game/abc';
    render(<App />);
    await waitFor(() => expect(sockets).toHaveLength(1));
    sockets[0]!.open();
    sockets[0]!.receive({
      type: 'joined',
      seat: 0,
      gameId: 'abc',
      pace: 'live',
      opponentName: null,
      linkMsLeft: 3 * 60_000,
    });
    expect(await screen.findByText(/It works for 3 more minutes\./)).toBeDefined();
  });

  it('stays where the player went while a cancel ran', async () => {
    let answer: (response: Response) => void = () => {};
    fakeServer({
      'GET /api/me': signedIn,
      'DELETE /api/games/abc/invite': () => new Promise<Response>((resolve) => (answer = resolve)),
    });
    window.location.hash = '#/game/abc';
    render(<App />);
    await joinAsMaker();
    await press('Cancel game');
    await press('Stop game');
    await press('Home');
    await press('How to play');
    await act(async () => answer(new Response(null, { status: 204 })));
    expect(window.location.hash).toBe('#/rules');
  });

  it('signs in first and then makes the game', async () => {
    let ana = false;
    const calls = fakeServer({
      'GET /api/auth/config': () => Response.json({ dev: true }),
      'GET /api/me': () => (ana ? signedIn() : signedOut()),
      'POST /api/games': made,
    });
    render(<App />);
    await press('Play with someone');
    expect(await heading('Sign in')).toBeDefined();
    ana = true;
    await press('Play as Ana');
    await waitFor(() => expect(window.location.hash).toBe('#/game/abc'));
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('does not make a second game after a lost answer, and Home shows the first', async () => {
    const calls = fakeServer({
      'GET /api/me': signedIn,
      'POST /api/games': () => Promise.reject(new TypeError('lost')),
      'GET /api/me/games': () =>
        Response.json({
          open: [
            {
              gameId: 'abc',
              openedAt: 1,
              opponent: null,
              pace: 'live',
              yourTurn: false,
              endsAt: null,
              waits: 'link',
            },
          ],
        }),
    });
    window.location.hash = '#/new';
    render(<App />);
    expect(await screen.findByRole('alert')).toBeDefined();
    await press('Home');
    expect(await screen.findByRole('button', { name: /Waiting for someone/ })).toBeDefined();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('says why no game was made at the limit', async () => {
    fakeServer({
      'GET /api/me': signedIn,
      'POST /api/games': () => Response.json({ error: 'too-many-games' }, { status: 409 }),
    });
    window.location.hash = '#/new';
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/too many open games/);
  });

  it('cancels the game after asking once', async () => {
    let answer = 500;
    const calls = fakeServer({
      'GET /api/me': signedIn,
      'DELETE /api/games/abc/invite': () => new Response(null, { status: answer }),
      'GET /api/me/games': noGames,
    });
    window.location.hash = '#/game/abc';
    render(<App />);
    await joinAsMaker();
    await press('Cancel game');
    await press('Keep it');
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);

    await press('Cancel game');
    await press('Stop game');
    expect((await screen.findByRole('alert')).textContent).toBe('Could not cancel. Try again.');

    answer = 204;
    await press('Cancel game');
    await press('Stop game');
    expect(await heading('Fourfold')).toBeDefined();
  });
});

describe('an invite link', () => {
  beforeEach(() => {
    window.location.hash = '#/game/abc?invite=1';
  });

  it('asks a signed-out visitor, and Play signs in and comes back to the game', async () => {
    fakeServer({
      'GET /api/me': signedOut,
      'GET /api/me/games': signedOut,
      'GET /api/auth/config': () => Response.json({ dev: false }),
    });
    render(<App />);
    expect(await screen.findByText(/a game of Fourfold/)).toBeDefined();
    await press('Play');
    expect(await heading('Sign in')).toBeDefined();
    expect(window.location.hash).toBe('#/signin?returnTo=%23%2Fgame%2Fabc');
  });

  it('leads Home with No thanks and takes no seat', async () => {
    fakeServer({ 'GET /api/me/games': noGames });
    render(<App />);
    await press('No thanks');
    expect(await heading('Fourfold')).toBeDefined();
    expect(sockets).toHaveLength(0);
  });

  it('takes a player with a seat straight to the game', async () => {
    fakeServer({
      'GET /api/me': signedIn,
      'GET /api/me/games': () =>
        Response.json({
          open: [
            {
              gameId: 'abc',
              pace: 'live',
              openedAt: 1,
              opponent: null,
              yourTurn: false,
              endsAt: null,
            },
          ],
        }),
    });
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/game/abc'));
  });

  it('never asks the device that made the game', async () => {
    localStorage.setItem('fourfold.made', JSON.stringify(['abc']));
    fakeServer({ 'GET /api/me': signedIn });
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/game/abc'));
    expect(screen.queryByRole('button', { name: 'No thanks' })).toBeNull();
  });
});
