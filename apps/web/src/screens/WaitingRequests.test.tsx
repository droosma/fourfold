import type { InviteItem, RematchItem } from '@fourfold/protocol';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { noteSignedIn } from '../data/signedIn';
import { stubWebSocket } from '../data/test-socket';
import { fakeServer, robin } from '../test/fakeServer';

const MINUTE = 60_000;

const item = (opponent: string, ago: number, left: number): InviteItem => ({
  gameId: opponent.toLowerCase(),
  pace: 'live',
  opponent,
  askedAt: Date.now() - ago,
  endsAt: Date.now() + left,
});

let invites: InviteItem[];
let rematches: RematchItem[];

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const button = (name: string) => screen.queryByRole('button', { name });
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await wait(0);
};
const cards = () => screen.queryAllByRole('region').map((card) => card.textContent);

async function show(hash = '#/', routes: Parameters<typeof fakeServer>[0] = {}) {
  noteSignedIn(true);
  const calls = fakeServer({
    'GET /api/me': () => Response.json(robin),
    'GET /api/me/games': () =>
      Response.json({ open: [], finished: [], rematches, invites, searches: [] }),
    ...routes,
  });
  window.location.hash = hash;
  render(<App />);
  await wait(0);
  return { loads: () => calls.filter((call) => call.path === '/api/me/games').length, calls };
}

function setVisibility(value: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(value);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
}

beforeEach(() => {
  vi.useFakeTimers();
  stubWebSocket();
  invites = [];
  rematches = [];
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.location.hash = '';
});

describe.each([
  ['Home', '#/'],
  ['My games', '#/games'],
])('what waits on %s', (_, hash) => {
  it('shows an invite within a minute, with the time left', async () => {
    await show(hash);
    expect(cards()).toEqual([]);
    invites = [item('Ben', 0, 10 * MINUTE)];
    await wait(MINUTE);
    expect(cards()).toEqual(['Ben invites youLive · 9 minutes leftPlayNo thanks']);
    expect(screen.queryByText('No games yet.')).toBeNull();
  });

  it('puts invites and rematch requests in one list, the newest first', async () => {
    invites = [item('Ben', 3 * MINUTE, 7 * MINUTE), item('Dan', MINUTE, 9 * MINUTE)];
    rematches = [item('Cleo', 2 * MINUTE, 8 * MINUTE)];
    await show(hash);
    expect(cards()).toEqual([
      expect.stringContaining('Dan invites you'),
      expect.stringContaining('Cleo wants a rematch'),
      expect.stringContaining('Ben invites you'),
    ]);
  });
});

describe('an invite', () => {
  it('leads into the game with Play', async () => {
    invites = [item('Ben', 0, 10 * MINUTE)];
    await show();
    await press('Play');
    expect(window.location.hash).toBe('#/game/ben');
  });

  it('goes away by itself when it is over, without a new load', async () => {
    invites = [item('Ben', 0, 30_000)];
    const { loads } = await show();
    expect(cards()).toHaveLength(1);
    await wait(30_000);
    expect(cards()).toEqual([]);
    expect(loads()).toBe(1);
  });

  it('says that it is over when Play comes too late', async () => {
    invites = [item('Ben', 0, 5000)];
    await show();
    vi.setSystemTime(Date.now() + 6000);
    await press('Play');
    expect(screen.getByText('This invite is over.')).toBeDefined();
    expect(window.location.hash).toBe('#/');
    expect(button('Play')).toBeNull();
  });

  it.each([204, 404, 409])('goes away with No thanks and the answer %i', async (status) => {
    invites = [item('Ben', 0, 10 * MINUTE)];
    const { calls } = await show('#/', {
      'DELETE /api/games/ben/invite': () => new Response(null, { status }),
    });
    await press('No thanks');
    expect(calls.some((call) => call.method === 'DELETE')).toBe(true);
    expect(cards()).toEqual([]);
  });

  it('stays when No thanks was not sent', async () => {
    invites = [item('Ben', 0, 10 * MINUTE)];
    await show('#/', {
      'DELETE /api/games/ben/invite': () => new Response(null, { status: 500 }),
    });
    await press('No thanks');
    expect(screen.getByText('Could not send your answer. Try again.')).toBeDefined();
    expect(cards()).toHaveLength(1);
  });

  it('asks to sign in when No thanks finds no session', async () => {
    invites = [item('Ben', 0, 10 * MINUTE)];
    await show('#/', {
      'DELETE /api/games/ben/invite': () => new Response(null, { status: 401 }),
    });
    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: 'No thanks' }));
    await waitFor(() => expect(window.location.hash).toBe('#/signin?returnTo=%23%2F'));
  });
});

describe('loading again', () => {
  it('asks once a minute, and not while the page is hidden', async () => {
    const { loads } = await show();
    await wait(MINUTE);
    await wait(MINUTE);
    expect(loads()).toBe(3);

    setVisibility('hidden');
    await wait(10 * MINUTE);
    expect(loads()).toBe(3);

    setVisibility('visible');
    await wait(0);
    expect(loads()).toBe(4);
    await wait(MINUTE);
    expect(loads()).toBe(5);
  });

  it('does not ask in a page that opens hidden', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const { loads } = await show();
    await wait(5 * MINUTE);
    expect(loads()).toBe(1);
  });

  it('stops after the session ended', async () => {
    const { loads } = await show('#/', {
      'GET /api/me/games': () => new Response(null, { status: 401 }),
    });
    await wait(5 * MINUTE);
    expect(loads()).toBe(1);
  });
});
