import type { MyGames, OpenGameItem } from '@fourfold/protocol';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { noteSignedIn } from '../data/signedIn';
import { SEARCH_TTL_MS } from '../data/search';
import { stubWebSocket } from '../data/test-socket';
import { fakeServer, robin } from '../test/fakeServer';
import { GameScreen } from './GameScreen';
import { GamesScreen } from './GamesScreen';
import { HomeScreen } from './HomeScreen';

const HOUR = 3_600_000;

type Server = Partial<Pick<MyGames, 'now' | 'open' | 'finished' | 'searches'>>;

const game = (gameId: string, rest: Partial<OpenGameItem> = {}): OpenGameItem => ({
  gameId,
  pace: 'relaxed',
  openedAt: Date.now(),
  opponent: 'Ben',
  yourTurn: false,
  endsAt: Date.now() + HOUR,
  ...rest,
});

const searching = () => [{ endsAt: Date.now() + SEARCH_TTL_MS }];

function server(state: Server, routes: Parameters<typeof fakeServer>[0] = {}) {
  return fakeServer({
    'GET /api/me': () => Response.json(robin),
    'GET /api/me/games': () =>
      Response.json({
        open: [],
        finished: [],
        rematches: [],
        invites: [],
        searches: [],
        ...state,
      }),
    ...routes,
  });
}

function home() {
  noteSignedIn(true);
  const props = {
    saved: false,
    onStart: vi.fn(),
    onContinue: vi.fn(),
    onPlayWithSomeone: vi.fn(),
    onSearchLive: vi.fn(),
    onOpenGame: vi.fn(),
    onGames: vi.fn(),
    onFriends: vi.fn(),
    onRules: vi.fn(),
    onProfile: vi.fn(),
  };
  return { ...props, ...render(<HomeScreen {...props} />) };
}

const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const has = (name: string) => screen.queryByRole('button', { name }) !== null;

async function searchAnytime() {
  await press('Find an opponent');
  await press('Anytime');
  await press('Search');
}

function waitingServer() {
  const state: Server = {};
  const calls = server(state, {
    'POST /api/search': () => {
      state.searches = searching();
      return Response.json(
        { state: 'waiting', endsAt: state.searches[0]!.endsAt },
        { status: 202 },
      );
    },
    'DELETE /api/search': () => {
      state.searches = [];
      return new Response(null, { status: 204 });
    },
  });
  return { state, calls };
}

const comeBack = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a search for an opponent', () => {
  it('opens a game that is found at once', async () => {
    server({}, { 'POST /api/search': () => Response.json({ state: 'matched', gameId: 'g1' }) });
    const { onOpenGame } = home();

    await searchAnytime();

    await waitFor(() => expect(onOpenGame).toHaveBeenCalledWith('g1'));
  });

  it('starts a live search without a request, and closes the sheet on Cancel', async () => {
    const calls = server({});
    const { onSearchLive } = home();

    await press('Find an opponent');
    await press('Search');

    expect(onSearchLive).toHaveBeenCalledOnce();
    expect(calls.some(({ path }) => path === '/api/search')).toBe(false);
    await press('Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a waiting search on Home with the time left, and stops it', async () => {
    const { calls } = waitingServer();
    home();
    await searchAnytime();

    await screen.findByText('Looking for an opponent');
    expect(screen.getByText(/Anytime · 6 days 23 hours left/)).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();

    await press('Stop');

    await waitFor(() => expect(screen.queryByText('Looking for an opponent')).toBeNull());
    expect(calls.some(({ method, path }) => method === 'DELETE' && path === '/api/search')).toBe(
      true,
    );
    expect(window.localStorage.getItem('fourfold.search')).toBeNull();
  });

  it('shows a waiting search on My games', async () => {
    server({ searches: searching() });
    render(<GamesScreen onHome={vi.fn()} onOpenGame={vi.fn()} />);

    await screen.findByText('Looking for an opponent');
    expect(has('Stop')).toBe(true);
    expect(screen.queryByText('No games yet.')).toBeNull();
  });

  it('says whom it found when a stop comes too late, and plays that game', async () => {
    const state: Server = { open: [game('old', { opponent: 'Ann' })], searches: searching() };
    server(state, {
      'DELETE /api/search': () => {
        state.searches = [];
        state.open = [...state.open!, game('new', { yourTurn: true })];
        return new Response('Not found', { status: 404 });
      },
    });
    const { onOpenGame } = home();

    await press('Stop');

    await screen.findByText('Your game against Ben has started');
    expect(screen.queryByText('Looking for an opponent')).toBeNull();
    expect(has('Game with BenYour turn')).toBe(false);
    await press('Play');
    expect(onOpenGame).toHaveBeenCalledWith('new');
    expect(screen.queryByText('Your game against Ben has started')).toBeNull();
  });

  it('says whom it found on a later visit, until that game is opened', async () => {
    const { state } = waitingServer();
    const first = home();
    await searchAnytime();
    await screen.findByText('Looking for an opponent');
    first.unmount();
    state.searches = [];
    state.open = [game('new', { yourTurn: true })];

    const second = home();
    await screen.findByText('Your game against Ben has started');
    second.unmount();
    const sockets = stubWebSocket();
    const opened = render(<GameScreen gameId="new" onHome={vi.fn()} />);
    await waitFor(() => expect(sockets).toHaveLength(1));
    opened.unmount();

    home();
    await screen.findByRole('button', { name: /Game with Ben/ });
    expect(screen.queryByText('Your game against Ben has started')).toBeNull();
  });

  it('finds the game when the server clock is behind the device clock', async () => {
    const serverNow = Date.now() - HOUR;
    const state: Server = {
      now: serverNow,
      searches: [{ endsAt: serverNow + SEARCH_TTL_MS }],
    };
    server(state);
    home();
    await screen.findByText('Looking for an opponent');
    state.searches = [];
    state.open = [game('new', { openedAt: serverNow, endsAt: serverNow + HOUR })];

    await comeBack();

    await screen.findByText('Your game against Ben has started');
  });

  it('knows a found game that is over when the server clock is behind', async () => {
    const serverNow = Date.now() - HOUR;
    const state: Server = {
      now: serverNow,
      searches: [{ endsAt: serverNow + SEARCH_TTL_MS }],
    };
    server(state);
    home();
    await screen.findByText('Looking for an opponent');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + SEARCH_TTL_MS + HOUR);
    state.now = serverNow + SEARCH_TTL_MS + HOUR;
    state.searches = [];
    state.finished = [
      {
        gameId: 'new',
        pace: 'relaxed',
        endedAt: serverNow,
        opponent: 'Ben',
        outcome: 'won',
        scores: [1, 0],
        reason: 'completed',
      },
    ];

    await comeBack();

    await waitFor(() => expect(screen.queryByText('Looking for an opponent')).toBeNull());
    expect(screen.queryByText('Nobody wanted to play this week. Search again?')).toBeNull();
  });

  it('forgets the search when the player does not search again', async () => {
    const { state } = waitingServer();
    const first = home();
    await searchAnytime();
    await screen.findByText('Looking for an opponent');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + SEARCH_TTL_MS + HOUR);
    state.searches = [];
    await comeBack();

    await press('No thanks');

    expect(screen.queryByText('Nobody wanted to play this week. Search again?')).toBeNull();
    first.unmount();
    home();
    await screen.findByRole('button', { name: 'Find an opponent' });
    await act(async () => {});
    expect(screen.queryByText('Nobody wanted to play this week. Search again?')).toBeNull();
  });

  it('asks to search again when nobody came in time', async () => {
    const { state, calls } = waitingServer();
    home();
    await searchAnytime();
    await screen.findByText('Looking for an opponent');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + SEARCH_TTL_MS + HOUR);
    state.searches = [];

    await comeBack();
    await screen.findByText('Nobody wanted to play this week. Search again?');
    await press('Search again');

    await screen.findByText('Looking for an opponent');
    expect(calls.filter(({ method }) => method === 'POST')).toHaveLength(2);
  });

  it.each([
    [409, 'You have too many open games. Finish or cancel one first.'],
    [503, 'We could not confirm the search. Look on Home before you try again.'],
  ])('says why when the server answers %i', async (status, text) => {
    server({}, { 'POST /api/search': () => Response.json({}, { status }) });
    home();

    await searchAnytime();

    expect((await screen.findByRole('alert')).textContent).toBe(text);
  });

  it('keeps the search when it cannot be stopped', async () => {
    server(
      { searches: searching() },
      { 'DELETE /api/search': () => new Response(null, { status: 503 }) },
    );
    home();

    await press('Stop');

    await screen.findByText('Could not stop the search. Try again.');
    expect(has('Stop')).toBe(true);
  });

  it('drops the stop failure when the search no longer waits', async () => {
    const state: Server = { searches: searching() };
    server(state, { 'DELETE /api/search': () => new Response(null, { status: 503 }) });
    home();
    await press('Stop');
    await screen.findByText('Could not stop the search. Try again.');
    state.searches = [];
    state.open = [game('new')];

    await comeBack();

    await screen.findByText('Your game against Ben has started');
    expect(screen.queryByText('Could not stop the search. Try again.')).toBeNull();
  });
});
