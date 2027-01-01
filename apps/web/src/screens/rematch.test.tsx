import { newGame, viewFor } from '@fourfold/engine';
import type { PlayerIndex } from '@fourfold/engine';
import type { ServerMessage } from '@fourfold/protocol';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { noteSignedIn } from '../data/signedIn';
import { stubWebSocket } from '../data/test-socket';
import type { FakeSocket } from '../data/test-socket';
import { fakeServer, robin } from '../test/fakeServer';

type GameOver = Extract<ServerMessage, { type: 'gameOver' }>;

let sockets: FakeSocket[];
const last = () => sockets.at(-1)!;
const signedIn = () => Response.json(robin);
const status = (code: number) => () => new Response(null, { status: code });
const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const button = (name: string) => screen.queryByRole('button', { name });
const sheet = () => screen.getByRole('dialog');
const line = () => within(sheet()).getByRole('status').textContent;

function gameOver(rest: Partial<GameOver> = {}) {
  act(() =>
    last().receive({
      type: 'gameOver',
      result: { scores: [2, 1], winners: [0], reason: 'completed' },
      startedAt: 1,
      endedAt: 2,
      rematchVotes: [false, false],
      rematchGameId: null,
      ...rest,
    }),
  );
}

async function openResult(seat: PlayerIndex = 0) {
  window.location.hash = '#/game/old';
  render(<App />);
  await waitFor(() => expect(sockets).toHaveLength(1));
  await act(() => new Promise((done) => setTimeout(done)));
  const state = newGame('rematch', 0);
  act(() => {
    last().open();
    last().receive({
      type: 'joined',
      seat,
      gameId: 'old',
      pace: 'live',
      opponentName: 'Ben',
    });
    last().receive({
      type: 'state',
      view: viewFor(
        { ...state, result: { scores: [2, 1], winners: [0], reason: 'completed' } },
        seat,
      ),
      seats: [
        { name: seat === 0 ? 'Robin' : 'Ben', connected: true },
        { name: seat === 0 ? 'Ben' : 'Robin', connected: true },
      ],
      deadline: null,
      msLeft: null,
    });
  });
  gameOver();
}

const request = {
  gameId: 'old',
  pace: 'live' as const,
  opponent: 'Ben',
  askedAt: Date.now(),
  endsAt: Date.now() + 600_000,
};
const games = () =>
  Response.json({ open: [], finished: [], rematches: [request], invites: [], searches: [] });

beforeEach(() => {
  sockets = stubWebSocket();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.location.hash = '';
});

describe('a rematch on the result', () => {
  it('asks and then waits for the other player, without a button', async () => {
    fakeServer({ 'GET /api/me': signedIn });
    await openResult();
    await press('Play again');
    expect(last().sent.at(-1)).toEqual({ type: 'rematch' });
    gameOver({ rematchVotes: [true, false] });
    expect(line()).toBe('Waiting for Ben…');
    expect(button('Play again')).toBeNull();
  });

  it.each<PlayerIndex>([0, 1])('takes seat %i to the new game when both want it', async (seat) => {
    fakeServer({ 'GET /api/me': signedIn });
    await openResult(seat);
    gameOver({ rematchVotes: seat === 0 ? [false, true] : [true, false] });
    expect(line()).toBe('Ben wants to play again.');
    await press('Play again');
    expect(last().sent.at(-1)).toEqual({ type: 'rematch' });
    gameOver({ rematchVotes: [true, true], rematchGameId: 'new' });
    await waitFor(() => expect(window.location.hash).toBe('#/game/new'));
    await waitFor(() => expect(last().url).toContain('/api/games/new'));
  });

  it.each<[string, Partial<GameOver>, string, boolean]>([
    [
      'the other declines',
      { rematchRefused: { reason: 'declined', seat: 1 } },
      'Ben does not want a rematch now.',
      true,
    ],
    [
      'you declined',
      { rematchRefused: { reason: 'declined', seat: 0 } },
      'You declined the rematch.',
      true,
    ],
    [
      'you are at the limit',
      { rematchRefused: { reason: 'too-many-games', seat: 0 } },
      'You have too many open games. Finish one first.',
      true,
    ],
    [
      'the other is at the limit',
      { rematchRefused: { reason: 'too-many-games', seat: 1 } },
      'Ben has too many open games.',
      true,
    ],
    [
      'the other deleted the account',
      { rematchRefused: { reason: 'player-gone', seat: 1 } },
      'Ben deleted the account.',
      false,
    ],
    [
      'the server is still making it',
      { rematchVotes: [true, true] },
      'Starting the new game…',
      false,
    ],
  ])('says so when %s', async (_, message, text, again) => {
    fakeServer({ 'GET /api/me': signedIn });
    await openResult();
    gameOver(message);
    expect(line()).toBe(text);
    expect(button('Play again') !== null).toBe(again);
  });

  it('keeps a refusal over later messages until a new request', async () => {
    fakeServer({ 'GET /api/me': signedIn });
    await openResult();
    gameOver({ rematchRefused: { reason: 'declined', seat: 1 } });
    gameOver();
    expect(line()).toBe('Ben does not want a rematch now.');
    gameOver({ rematchVotes: [true, false] });
    gameOver();
    expect(line()).toBe('');
  });

  it('offers no button without a connection', async () => {
    fakeServer({ 'GET /api/me': signedIn });
    await openResult();
    act(() => last().drop(4000));
    expect(line()).toBe('Not connected. A rematch is not possible now.');
    expect(button('Play again')).toBeNull();
  });

  it('declines a request', async () => {
    const calls = fakeServer({
      'GET /api/me': signedIn,
      'DELETE /api/games/old/rematch': status(204),
    });
    await openResult();
    gameOver({ rematchVotes: [false, true] });
    await press('No thanks');
    await waitFor(() => expect(calls.some((call) => call.method === 'DELETE')).toBe(true));
    gameOver({ rematchRefused: { reason: 'declined', seat: 0 } });
    expect(line()).toBe('You declined the rematch.');
    expect(button('No thanks')).toBeNull();
  });

  it('says when the answer was not sent', async () => {
    fakeServer({ 'GET /api/me': signedIn, 'DELETE /api/games/old/rematch': status(500) });
    await openResult();
    gameOver({ rematchVotes: [false, true] });
    await press('No thanks');
    await waitFor(() => expect(line()).toBe('Could not send your answer. Try again.'));
    expect(button('No thanks')).not.toBeNull();
  });

  it.each<[string, () => void, string]>([
    [
      'the server has declined it',
      () => gameOver({ rematchRefused: { reason: 'declined', seat: 0 } }),
      'You declined the rematch.',
    ],
    [
      'the connection drops',
      () => act(() => last().drop(4000)),
      'Not connected. A rematch is not possible now.',
    ],
  ])('stops saying the answer was not sent when %s', async (_, change, text) => {
    fakeServer({ 'GET /api/me': signedIn, 'DELETE /api/games/old/rematch': status(500) });
    await openResult();
    gameOver({ rematchVotes: [false, true] });
    await press('No thanks');
    await waitFor(() => expect(line()).toBe('Could not send your answer. Try again.'));
    change();
    expect(line()).toBe(text);
  });

  it('asks to sign in when No thanks finds no session', async () => {
    fakeServer({ 'GET /api/me': signedIn, 'DELETE /api/games/old/rematch': status(401) });
    await openResult();
    gameOver({ rematchVotes: [false, true] });
    await press('No thanks');
    await waitFor(() => expect(window.location.hash).toBe('#/signin?returnTo=%23%2Fgame%2Fold'));
  });
});

describe.each([
  ['Home', '#/', '#/signin?returnTo=%23%2F'],
  ['My games', '#/games', '#/signin?returnTo=%23%2Fgames'],
])('a request that waits on %s', (_, hash, signInRoute) => {
  function show(routes: Parameters<typeof fakeServer>[0]) {
    noteSignedIn(true);
    const calls = fakeServer({ 'GET /api/me': signedIn, 'GET /api/me/games': games, ...routes });
    window.location.hash = hash;
    render(<App />);
    return calls;
  }

  it('opens the new game with Play', async () => {
    show({ 'POST /api/games/old/rematch': () => Response.json({ gameId: 'new' }) });
    await press('Play');
    await waitFor(() => expect(window.location.hash).toBe('#/game/new'));
  });

  it('goes away with No thanks', async () => {
    const calls = show({ 'DELETE /api/games/old/rematch': status(204) });
    await press('No thanks');
    await waitFor(() => expect(screen.queryByText('Ben wants a rematch')).toBeNull());
    expect(calls.some((call) => call.method === 'DELETE')).toBe(true);
  });

  it.each([
    [status(404), 'This rematch request is over.'],
    [
      () => Response.json({ error: 'too-many-games' }, { status: 409 }),
      'No new game: you or Ben has 5 open games.',
    ],
    [() => Response.json({ error: 'player-gone' }, { status: 409 }), 'Ben deleted the account.'],
  ])('says why no game started and drops the request', async (answer, text) => {
    show({ 'POST /api/games/old/rematch': answer });
    await press('Play');
    expect(await screen.findByText(text)).toBeDefined();
    expect(button('Play')).toBeNull();
  });

  it.each([
    ['Play', 'POST /api/games/old/rematch'],
    ['No thanks', 'DELETE /api/games/old/rematch'],
  ])('asks to sign in when %s finds no session', async (name, route) => {
    show({ [route]: status(401) });
    await press(name);
    await waitFor(() => expect(window.location.hash).toBe(signInRoute));
  });

  it.each([
    ['Play', 'POST /api/games/old/rematch', status(404)],
    ['No thanks', 'DELETE /api/games/old/rematch', status(204)],
  ])('keeps the focus in place after %s', async (name, route, answer) => {
    show({ [route]: answer });
    const pressed = await screen.findByRole('button', { name });
    const list = pressed.closest('[role="status"]');
    pressed.focus();
    fireEvent.click(pressed);
    await waitFor(() => expect(button(name)).toBeNull());
    expect(document.activeElement).toBe(list);
  });

  it('stays without the line that there are no games', async () => {
    show({});
    await screen.findByText('Ben wants a rematch');
    expect(screen.queryByText('No games yet.')).toBeNull();
  });

  it('drops the line that the answer was not sent with its request', async () => {
    let waits = true;
    show({
      'GET /api/me/games': () =>
        Response.json({
          open: [],
          finished: [],
          rematches: waits ? [request] : [],
          invites: [],
          searches: [],
        }),
      'POST /api/games/old/rematch': status(503),
    });
    await press('Play');
    await screen.findByText('Could not send your answer. Try again.');

    waits = false;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));

    await waitFor(() => expect(screen.queryByText('Ben wants a rematch')).toBeNull());
    expect(screen.queryByText('Could not send your answer. Try again.')).toBeNull();
  });

  it('keeps the request when the answer was not sent', async () => {
    show({ 'POST /api/games/old/rematch': status(503) });
    await press('Play');
    expect(await screen.findByText('Could not send your answer. Try again.')).toBeDefined();
    expect(button('Play')).not.toBeNull();
  });
});
