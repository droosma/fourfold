import { newGame, viewFor } from '@fourfold/engine';
import type { GameEvent, PlacedTree, PlayerView } from '@fourfold/engine';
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
const noGames = () =>
  Response.json({ open: [], finished: [], rematches: [], invites: [], searches: [] });

async function joinAsMaker(pace: 'live' | 'relaxed' = 'live') {
  await waitFor(() => expect(sockets).toHaveLength(1));
  sockets[0]!.open();
  sockets[0]!.receive({ type: 'joined', seat: 0, gameId: 'abc', pace, opponentName: null });
}

beforeEach(() => {
  sockets = stubWebSocket();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});

afterEach(() => {
  writeText.mockClear();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.removeItem('fourfold.pace');
});

describe('play with someone', () => {
  it('gets from Home to the link in two taps and copies it', async () => {
    const calls = fakeServer({ 'GET /api/me': signedIn, 'POST /api/games': made });
    render(<App />);
    await press('Play with someone');
    await press('Get a link');
    await joinAsMaker();
    expect(calls.find((call) => call.method === 'POST')!.body).toEqual({ pace: 'live' });

    const link = `${location.origin}/#/game/abc?invite=1`;
    expect(await screen.findByText(link)).toBeDefined();
    await press('Copy the link');
    expect(await screen.findByText('Link copied')).toBeDefined();
    expect(writeText).toHaveBeenCalledWith(link);
  });

  it('remembers the choice, which is Live the first time', async () => {
    fakeServer({ 'GET /api/me': signedIn });
    window.location.hash = '#/new';
    const first = render(<App />);
    const pressed = async (name: string) =>
      (await screen.findByRole('button', { name })).getAttribute('aria-pressed');
    expect(await pressed('Live')).toBe('true');
    await press('Anytime');
    first.unmount();

    render(<App />);
    expect(await pressed('Anytime')).toBe('true');
    expect(await pressed('Live')).toBe('false');
  });

  it('makes an Anytime game, which the player can leave', async () => {
    const calls = fakeServer({
      'GET /api/me': signedIn,
      'POST /api/games': made,
      'GET /api/me/games': noGames,
    });
    window.location.hash = '#/new';
    render(<App />);
    await press('Anytime');
    await press('Get a link');
    await joinAsMaker('relaxed');

    expect(calls.find((call) => call.method === 'POST')!.body).toEqual({ pace: 'relaxed' });
    expect(
      await screen.findByText(`${location.origin}/#/game/abc?invite=1&pace=relaxed`),
    ).toBeDefined();
    expect(screen.getByText('You can leave, your game waits here.')).toBeDefined();
    await press('Home');
    expect(await heading('Fourfold')).toBeDefined();
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
  });

  const withTrees = (view: PlayerView, forest: PlacedTree[]): PlayerView => ({
    ...view,
    others: [{ ...view.others[0]!, forest }],
  });

  async function openOnYourTurn(lastMoves?: GameEvent[], theirs: PlacedTree[] = []) {
    fakeServer({ 'GET /api/me': signedIn });
    window.location.hash = '#/game/abc';
    const rendered = render(<App />);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets.pop()!;
    socket.open();
    socket.receive({
      type: 'joined',
      seat: 0,
      gameId: 'abc',
      pace: 'relaxed',
      opponentName: 'Ben',
    });
    socket.receive({
      type: 'state',
      view: withTrees(viewFor(newGame('away', 0), 0), theirs),
      seats: [
        { name: 'Robin', connected: true },
        { name: 'Ben', connected: false },
      ],
      deadline: 0,
      msLeft: 60_000,
      lastMoves,
    });
    await screen.findByRole('heading', { name: 'Game' });
    return rendered;
  }

  const told = () => screen.queryByText(/^Ben |^Frost /)?.textContent;

  it('tells the last moves of the other when the game opens, also after a reload', async () => {
    const lastMoves: GameEvent[] = [
      { type: 'handSwapped', player: 1 },
      { type: 'anotherTurn', player: 1 },
      { type: 'frost', count: 1 },
    ];
    const line = 'Ben swapped their hand. Ben gets another turn. Frost card 1 of 3.';
    const first = await openOnYourTurn(lastMoves);
    expect(told()).toBe(line);
    first.unmount();

    await openOnYourTurn(lastMoves);
    expect(told()).toBe(line);
  });

  it('marks the tree that the other changed when the game opens', async () => {
    await openOnYourTurn(
      [{ type: 'played', player: 1, cardId: 't1', as: { type: 'tree' }, paid: [] }],
      [{ cardId: 't1', kind: 'pine', guests: {} }],
    );
    fireEvent.click(screen.getByRole('button', { name: /^Ben, / }));
    expect(document.querySelectorAll('[aria-description="changed last"]')).toHaveLength(1);
  });

  it('tells nothing when the other did nothing', async () => {
    await openOnYourTurn();
    expect(told()).toBeUndefined();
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
      'GET /api/auth/config': () => Response.json({ dev: true, google: true }),
      'GET /api/me': () => (ana ? signedIn() : signedOut()),
      'POST /api/games': made,
    });
    render(<App />);
    await press('Play with someone');
    expect(await heading('Sign in')).toBeDefined();
    ana = true;
    await press('Play as Ana');
    await press('Get a link');
    await waitFor(() => expect(window.location.hash).toBe('#/game/abc'));
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('does not make a second game after a lost answer, and My games shows the first', async () => {
    const calls = fakeServer({
      'GET /api/me': signedIn,
      'POST /api/games': () => Promise.reject(new TypeError('lost')),
      'GET /api/me/games': () =>
        Response.json({
          finished: [],
          rematches: [],
          invites: [],
          searches: [],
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
    await press('Get a link');
    expect(await screen.findByRole('alert')).toBeDefined();
    await press('Home');
    await press('My games');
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
    await press('Get a link');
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

  it.each([
    ['', 'Live.', 'You are both here. 60 seconds per turn.'],
    ['&pace=relaxed', 'Anytime.', 'Play when it suits you. Up to 3 days per turn.'],
  ])('names the kind of game of a link with "%s"', async (words, kind, line) => {
    window.location.hash = `#/game/abc?invite=1${words}`;
    fakeServer({ 'GET /api/me/games': noGames });
    render(<App />);
    expect(await screen.findByText(kind)).toBeDefined();
    expect(screen.getByText(kind).parentElement!.textContent).toBe(`${kind} ${line}`);
  });

  it('asks a signed-out visitor, and Play signs in and comes back to the game', async () => {
    fakeServer({
      'GET /api/me': signedOut,
      'GET /api/me/games': signedOut,
      'GET /api/auth/config': () => Response.json({ dev: false, google: true }),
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
          finished: [],
          rematches: [],
          invites: [],
          searches: [],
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
