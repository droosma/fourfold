import { newGame, viewFor } from '@fourfold/engine';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { forgetBlocked } from '../data/blocks';
import { stubWebSocket } from '../data/test-socket';
import type { FakeSocket } from '../data/test-socket';
import { fakeServer, noStats, robin } from '../test/fakeServer';

let sockets: FakeSocket[];
const last = () => sockets.at(-1)!;
const signedIn = () => Response.json(robin);
const status = (code: number) => () => new Response(null, { status: code });
const friend = (state: string) => () => Response.json({ friend: state });
const refused = (body: object) => () => Response.json(body, { status: 409 });
const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const button = (name: string) => screen.queryByRole('button', { name });
const result = () => screen.getByRole('dialog');

type Routes = Parameters<typeof fakeServer>[0];

const server = (routes: Routes = {}) =>
  fakeServer({
    'GET /api/me': signedIn,
    'GET /api/games/old/friend': friend('none'),
    ...routes,
  });

async function openTable(over: boolean) {
  window.location.hash = '#/game/old';
  render(<App />);
  await waitFor(() => expect(sockets).toHaveLength(1));
  await act(() => new Promise((done) => setTimeout(done)));
  const state = newGame('opponent', 0);
  const ended = { scores: [2, 1], winners: [0 as const], reason: 'completed' as const };
  act(() => {
    last().open();
    last().receive({ type: 'joined', seat: 0, gameId: 'old', pace: 'live', opponentName: 'Ben' });
    last().receive({
      type: 'state',
      view: viewFor(over ? { ...state, result: ended } : state, 0),
      seats: [
        { name: 'Robin', connected: true },
        { name: 'Ben', connected: true },
      ],
      deadline: null,
      msLeft: null,
    });
  });
  if (!over) return;
  act(() =>
    last().receive({
      type: 'gameOver',
      result: ended,
      startedAt: 1,
      endedAt: 2,
      rematchVotes: [false, false],
      rematchGameId: null,
    }),
  );
}

async function block() {
  await press('Block Ben');
  await press('Block');
}

beforeEach(() => {
  sockets = stubWebSocket();
});

afterEach(() => {
  cleanup();
  forgetBlocked();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.location.hash = '';
});

describe.each([
  ['the result', true],
  ['the menu of the table', false],
])('the other player on %s', (_, over) => {
  async function open(routes?: Routes) {
    const calls = server(routes);
    await openTable(over);
    if (!over) await press('Game menu');
    return calls;
  }

  it('has the line for the screen reader before the block, and outside the menu', async () => {
    await open({ 'POST /api/me/blocks': status(204) });
    const lines = () => [...document.querySelectorAll('[aria-live="polite"]')];
    const before = lines();
    await block();
    await screen.findByText('Ben is blocked', { selector: '[aria-live]' });
    expect(before).toContain(screen.getByText('Ben is blocked', { selector: '[aria-live]' }));
  });

  it('is blocked and said so when the browser keeps no data', async () => {
    await open({ 'POST /api/me/blocks': status(204) });
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await block();
    expect(await screen.findByText('Ben is blocked', { selector: '[aria-live]' })).toBeDefined();
    expect(button('Block Ben')).toBeNull();
    write.mockRestore();
  });

  it('can be added as a friend', async () => {
    const calls = await open({ 'POST /api/games/old/friend': friend('asked') });
    await waitFor(() =>
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add friend' }).disabled).toBe(
        false,
      ),
    );
    await press('Add friend');
    expect(await screen.findByText('Request sent')).toBeDefined();
    expect(button('Add friend')).toBeNull();
    expect(button('Block Ben')).not.toBeNull();
    expect(calls.some((call) => call.method === 'POST')).toBe(true);
  });

  it.each([
    ['asked', 'Request sent'],
    ['friend', 'Friends'],
  ])('shows %s without Add friend', async (state, text) => {
    await open({ 'GET /api/games/old/friend': friend(state) });
    expect(await screen.findAllByText(text)).not.toHaveLength(0);
    expect(button('Add friend')).toBeNull();
    expect(button('Block Ben')).not.toBeNull();
  });

  it('is blocked after one question, without leaving the page', async () => {
    const calls = await open({ 'POST /api/me/blocks': status(204) });
    await press('Block Ben');
    expect(screen.getByText(/and Ben is not told/)).toBeDefined();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    await press('Block');
    expect(await screen.findByText('Ben is blocked', { selector: '[aria-live]' })).toBeDefined();
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ gameId: 'old' });
    expect(button('Block Ben')).toBeNull();
    expect(button('Add friend')).toBeNull();
    expect(window.location.hash).toBe('#/game/old');
  });

  it('is not blocked after Cancel', async () => {
    const calls = await open();
    await press('Block Ben');
    await press('Cancel');
    expect(button('Cancel')).toBeNull();
    expect(button('Block Ben')).not.toBeNull();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it.each([
    [status(500), 'Could not block Ben. Try again.'],
    [refused({ error: 'player-gone' }), 'Ben deleted the account.'],
    [refused({ error: 'too-many-blocks' }), 'You have blocked 200 players. Unblock one first.'],
  ])('says why a block did not happen', async (answer, text) => {
    await open({ 'POST /api/me/blocks': answer });
    await block();
    expect((await screen.findByRole('alert')).textContent).toBe(text);
  });

  it.each([
    [status(500), 'Could not send your request. Try again.'],
    [refused({ error: 'player-gone' }), 'Ben deleted the account.'],
    [refused({ error: 'blocked' }), 'Ben is blocked'],
    [refused({ error: 'too-many-requests', player: 'you' }), 'You already have 100 open requests.'],
  ])('says why a friend request did not happen', async (answer, text) => {
    await open({ 'POST /api/games/old/friend': answer });
    await screen.findByRole('button', { name: 'Add friend' });
    await waitFor(() => expect(button('Add friend')?.hasAttribute('disabled')).toBe(false));
    await press('Add friend');
    expect(await screen.findAllByText(text)).not.toHaveLength(0);
  });
});

describe('after a block', () => {
  it('offers no rematch on the result', async () => {
    server({ 'POST /api/me/blocks': status(204) });
    await openTable(true);
    expect(within(result()).getByRole('button', { name: 'Play again' })).toBeDefined();
    await block();
    await screen.findByText('Ben is blocked', { selector: '[aria-live]' });
    expect(button('Play again')).toBeNull();
  });

  it('offers no rematch when the block came from the menu', async () => {
    server({ 'POST /api/me/blocks': status(204) });
    await openTable(false);
    await press('Game menu');
    await block();
    await screen.findByText('Ben is blocked', { selector: '[aria-live]' });
    act(() =>
      last().receive({
        type: 'gameOver',
        result: { scores: [2, 1], winners: [0], reason: 'resign' },
        startedAt: 1,
        endedAt: 2,
        rematchVotes: [false, true],
        rematchGameId: null,
      }),
    );
    expect(button('Play again')).toBeNull();
    expect(button('No thanks')).toBeNull();
  });
});

describe('the blocked players on Profile', () => {
  const list = () => Response.json({ blocks: [{ id: 'b1', name: 'Ben', blockedAt: 1 }] });

  function open(routes: Routes) {
    const calls = fakeServer({
      'GET /api/me': signedIn,
      'GET /api/me/stats': () => Response.json(noStats),
      'GET /api/me/blocks': list,
      ...routes,
    });
    window.location.hash = '#/profile';
    render(<App />);
    return calls;
  }

  it('are unblocked without leaving the page', async () => {
    const calls = open({ 'DELETE /api/me/blocks/b1': status(204) });
    await press('Unblock Ben');
    expect(await screen.findByText('Ben is not blocked now.')).toBeDefined();
    expect(button('Unblock Ben')).toBeNull();
    expect(calls.some((call) => call.method === 'DELETE')).toBe(true);
    expect(window.location.hash).toBe('#/profile');
  });

  it('stay when the unblock fails', async () => {
    open({ 'DELETE /api/me/blocks/b1': status(500) });
    await press('Unblock Ben');
    expect(await screen.findByText('Could not unblock Ben. Try again.')).toBeDefined();
    expect(button('Unblock Ben')).not.toBeNull();
  });

  it('can be loaded again after a failure', async () => {
    let fails = true;
    open({ 'GET /api/me/blocks': () => (fails ? new Response(null, { status: 500 }) : list()) });
    await screen.findByText('Your blocked players did not load.');
    fails = false;
    await press('Try again');
    expect(await screen.findByRole('button', { name: 'Unblock Ben' })).toBeDefined();
  });

  it('ask to sign in when the session ended', async () => {
    open({ 'GET /api/me/blocks': status(401) });
    await waitFor(() => expect(window.location.hash).toContain('#/signin'));
  });
});
