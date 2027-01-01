import { newGame, viewFor } from '@fourfold/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLiveSearch } from './liveSearch';
import { FakeSocket } from './test-socket';

let sockets: FakeSocket[];
const searches: { close(): void }[] = [];

const socketsTo = (path: string) =>
  sockets.filter((socket) => new URL(socket.url).pathname === path);
const searchSocket = () => socketsTo('/api/search/live').at(-1)!;
const gameSocket = (gameId: string) => socketsTo(`/api/games/${gameId}`).at(-1)!;

const say = (message: object) => searchSocket().frame(JSON.stringify(message));

function deal(gameId: string) {
  const socket = gameSocket(gameId);
  socket.open();
  socket.receive({ type: 'joined', seat: 0, gameId, pace: 'live', opponentName: 'Ben' });
  socket.receive({
    type: 'state',
    view: viewFor(newGame('live', 0), 0),
    seats: [
      { name: 'Ana', connected: true },
      { name: 'Ben', connected: true },
    ],
    deadline: 0,
    msLeft: 60_000,
  });
}

function start() {
  const search = createLiveSearch((url) => {
    const socket = new FakeSocket(url);
    sockets.push(socket);
    return socket as unknown as WebSocket;
  });
  searches.push(search);
  searchSocket().open();
  return search;
}

beforeEach(() => {
  sockets = [];
  vi.useFakeTimers();
});

afterEach(() => {
  for (const search of searches.splice(0)) search.close();
  vi.useRealTimers();
});

describe('a live search', () => {
  it('connects, then counts the time that it waits', () => {
    const search = start();
    const changed = vi.fn();
    search.subscribe(changed);
    expect(search.get()).toEqual({ phase: 'connecting', waitedMs: 0 });

    say({ type: 'searching', waitedMs: 2000 });
    expect(search.get()).toEqual({ phase: 'searching', waitedMs: 2000 });
    vi.advanceTimersByTime(3000);

    expect(search.get().waitedMs).toBe(5000);
    expect(changed).toHaveBeenCalled();
  });

  it('says when nobody is there, and keeps the socket open', () => {
    const search = start();
    say({ type: 'searching', waitedMs: 0 });

    say({ type: 'nobody' });

    expect(search.get().phase).toBe('nobody');
    expect(searchSocket().closedWith).toBeUndefined();
    expect(searchSocket().readyState).toBe(1);
  });

  it('joins the game of a match, also after nobody, and then ends', () => {
    const search = start();
    say({ type: 'searching', waitedMs: 0 });
    say({ type: 'nobody' });

    say({ type: 'matched', gameId: 'g1' });
    expect(search.get().phase).toBe('searching');
    expect(searchSocket().readyState).toBe(1);
    deal('g1');

    expect(search.get()).toMatchObject({ phase: 'matched', gameId: 'g1' });
    expect(gameSocket('g1').sent).toContainEqual({ type: 'join' });
    expect(gameSocket('g1').readyState).toBe(3);
    expect(searchSocket().readyState).toBe(3);
  });

  it('joins a match once when the server names it again', () => {
    start();
    say({ type: 'matched', gameId: 'g1' });
    say({ type: 'matched', gameId: 'g1' });

    expect(socketsTo('/api/games/g1')).toHaveLength(1);
  });

  it('is looking again when a new connection names the same match', () => {
    const search = start();
    say({ type: 'matched', gameId: 'g1' });
    searchSocket().drop();
    vi.advanceTimersByTime(1000);
    expect(search.get().phase).toBe('connecting');

    say({ type: 'matched', gameId: 'g1' });

    expect(search.get().phase).toBe('searching');
    expect(socketsTo('/api/games/g1')).toHaveLength(1);
  });

  it('waits on when the other player does not join', () => {
    const search = start();
    say({ type: 'matched', gameId: 'g1' });

    say({ type: 'searching', waitedMs: 20_000 });

    expect(search.get()).toMatchObject({ phase: 'searching', waitedMs: 20_000 });
    expect(gameSocket('g1').readyState).toBe(3);
  });

  it('is a match when the server ends the search because the game started', () => {
    const search = start();
    say({ type: 'matched', gameId: 'g1' });

    searchSocket().drop(1000);

    expect(search.get()).toMatchObject({ phase: 'matched', gameId: 'g1' });
    vi.advanceTimersByTime(60_000);
    expect(socketsTo('/api/search/live')).toHaveLength(1);
  });

  it('keeps the time waited over a lost connection', () => {
    const search = start();
    say({ type: 'searching', waitedMs: 10_000 });

    searchSocket().drop();
    expect(search.get()).toEqual({ phase: 'connecting', waitedMs: 10_000 });
    vi.advanceTimersByTime(1000);
    expect(search.get().waitedMs).toBe(11_000);

    expect(socketsTo('/api/search/live')).toHaveLength(2);
    say({ type: 'searching', waitedMs: 11_000 });
    expect(search.get()).toEqual({ phase: 'searching', waitedMs: 11_000 });
  });

  it('stays at nobody over a lost connection', () => {
    const search = start();
    say({ type: 'searching', waitedMs: 61_000 });
    say({ type: 'nobody' });

    searchSocket().drop();
    vi.advanceTimersByTime(500);
    say({ type: 'searching', waitedMs: 61_500 });

    expect(search.get().phase).toBe('nobody');
  });

  it('ends when the server refuses it', () => {
    const search = start();

    say({ type: 'refused', code: 'replaced' });
    searchSocket().drop(4000);
    vi.advanceTimersByTime(60_000);

    expect(search.get()).toMatchObject({ phase: 'refused', code: 'replaced' });
    expect(socketsTo('/api/search/live')).toHaveLength(1);
  });

  it('ends the search and the join on close, with a normal close', () => {
    const search = start();
    say({ type: 'matched', gameId: 'g1' });

    search.close();
    vi.advanceTimersByTime(60_000);

    expect(sockets.map((socket) => [socket.readyState, socket.closedWith])).toEqual([
      [3, undefined],
      [3, undefined],
    ]);
  });
});
