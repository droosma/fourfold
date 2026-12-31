import { newGame, viewFor } from '@fourfold/engine';
import type { GameEvent, PlayerView } from '@fourfold/engine';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createGameConnection } from './gameConnection';
import { FakeSocket } from './test-socket';

const view = viewFor(newGame('seed', 0), 0);
const sockets: FakeSocket[] = [];
const connections: ReturnType<typeof createGameConnection>[] = [];

function connect() {
  const connection = createGameConnection('abc', (url) => {
    const socket = new FakeSocket(url);
    sockets.push(socket);
    return socket as unknown as WebSocket;
  });
  connections.push(connection);
  return connection;
}

const last = () => sockets.at(-1)!;

function join(socket = last()) {
  socket.open();
  socket.receive({ type: 'joined', seat: 0, gameId: 'abc', pace: 'live', opponentName: null });
}

function deal(shown: PlayerView = view, lastMoves?: GameEvent[]) {
  last().receive({
    type: 'state',
    view: shown,
    seats: [
      { name: 'Ann', connected: true },
      { name: 'Ben', connected: true },
    ],
    deadline: 5000,
    msLeft: 4000,
    lastMoves,
  });
}

function setVisibility(value: 'visible' | 'hidden') {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(value);
  document.dispatchEvent(new Event('visibilitychange'));
}

const turnEnded: GameEvent = { type: 'turnEnded', player: 0, next: 1 };
const frost: GameEvent = { type: 'frost', count: 1 };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  connections.splice(0).forEach((connection) => connection.close());
  sockets.length = 0;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const noRematch = { rematchVotes: [false, false] as [boolean, boolean], rematchGameId: null };

describe('a connection to a game', () => {
  it('joins the game and follows it from connecting to over', () => {
    const connection = connect();
    const listener = vi.fn();
    connection.subscribe(listener);
    expect(last().url).toBe('ws://localhost:3000/api/games/abc');
    expect(connection.get().phase).toBe('connecting');

    join();
    expect(last().sent).toEqual([{ type: 'join' }]);
    expect(connection.get()).toMatchObject({ phase: 'waiting', seat: 0, online: true });

    deal();
    expect(connection.get()).toMatchObject({
      phase: 'playing',
      opponentName: 'Ben',
      opponentConnected: true,
      view,
      deadline: 5000,
      result: null,
    });

    const result = { scores: [3, 1], winners: [0 as const], reason: 'resign' as const };
    last().receive({ type: 'gameOver', result, startedAt: 1, endedAt: 2, ...noRematch });
    expect(connection.get()).toMatchObject({ phase: 'over', deadline: null, result });
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('counts the time left from the arrival, whatever the clock of the device says', () => {
    vi.setSystemTime(1_000_000);
    const connection = connect();
    join();
    deal();
    expect(connection.get().turnEndsAt).toBe(1_004_000);
  });

  it('keeps the events since the start of your last turn', () => {
    const connection = connect();
    join();
    deal({ ...view, current: 0 });
    last().receive({ type: 'events', events: [turnEnded] });
    deal({ ...view, current: 1 });
    last().receive({ type: 'events', events: [frost] });
    deal({ ...view, current: 0, turn: 3 });
    expect(connection.get().recent).toEqual([turnEnded, frost]);

    last().receive({ type: 'events', events: [frost] });
    deal({ ...view, current: 1, turn: 3 });
    expect(connection.get().recent).toEqual([frost]);
  });

  it('starts the recent events with the last moves of the other', () => {
    const connection = connect();
    join();
    deal(view, [turnEnded]);
    deal();
    expect(connection.get().recent).toEqual([turnEnded]);

    last().drop();
    vi.advanceTimersByTime(500);
    join();
    deal({ ...view, turn: view.turn + 2 }, [frost]);
    expect(connection.get().recent).toEqual([frost]);
  });

  it('comes back after a loss, joins again and has the same state', () => {
    const connection = connect();
    join();
    deal();
    last().receive({ type: 'events', events: [frost] });
    deal();
    const before = connection.get();

    last().drop();
    expect(connection.get()).toMatchObject({ online: false, phase: 'playing', view });
    vi.advanceTimersByTime(499);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);
    join();
    deal();
    expect(last().sent).toEqual([{ type: 'join' }]);
    expect(connection.get()).toEqual({ ...before, turnEndsAt: Date.now() + 4000 });
  });

  it('forgets the recent events when the game moved on during a loss', () => {
    const connection = connect();
    join();
    deal();
    last().receive({ type: 'events', events: [frost] });
    deal();
    last().drop();
    vi.advanceTimersByTime(500);
    join();
    deal({ ...view, turn: view.turn + 1 });
    expect(connection.get().recent).toEqual([]);
  });

  it('waits longer after each loss, up to a maximum', () => {
    connect();
    const waits: number[] = [];
    for (let loss = 0; loss < 22; loss += 1) {
      const count = sockets.length;
      const lostAt = Date.now();
      last().drop();
      while (sockets.length === count) vi.advanceTimersByTime(100);
      waits.push(Date.now() - lostAt);
    }
    expect(waits.slice(0, 6)).toEqual([500, 1000, 2000, 4000, 5000, 5000]);
    expect(waits.slice(-3)).toEqual([15_000, 15_000, 15_000]);
    expect(Math.max(...waits)).toBe(15_000);
  });

  it.each([1000, 1001, 1006, 1011, 4001])('comes back after the close code %i', (code) => {
    connect();
    join();
    last().drop(code);
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
  });

  it('gives up a socket that is not joined in time', () => {
    connect();
    vi.advanceTimersByTime(8000);
    expect(sockets[0]!.closedWith).toBe(4001);
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
  });

  it('pings a quiet server and keeps a socket that answers', () => {
    const connection = connect();
    join();
    vi.advanceTimersByTime(10_000);
    expect(last().sent.at(-1)).toBe('ping');
    last().frame('pong');
    vi.advanceTimersByTime(5000);
    expect(sockets).toHaveLength(1);
    expect(connection.get().online).toBe(true);
  });

  it('drops a socket without a PONG and connects again', () => {
    const connection = connect();
    join();
    vi.advanceTimersByTime(15_000);
    expect(sockets[0]!.closedWith).toBe(4001);
    expect(connection.get().online).toBe(false);
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
  });

  it('asks sooner after a move without an answer and does not send it again', () => {
    const connection = connect();
    join();
    deal();
    expect(connection.send({ type: 'resign' })).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(last().sent.at(-1)).toBe('ping');
    vi.advanceTimersByTime(5500);
    join();
    deal();
    expect(sockets).toHaveLength(2);
    expect(last().sent).toEqual([{ type: 'join' }]);
  });

  it('connects at once when the network is back', () => {
    connect();
    join();
    window.dispatchEvent(new Event('offline'));
    expect(sockets[0]!.closedWith).toBe(4001);
    window.dispatchEvent(new Event('online'));
    expect(sockets).toHaveLength(2);
  });

  it.each(['visible', 'pageshow'])('connects at once when the page is back (%s)', (how) => {
    connect();
    join();
    last().drop();
    if (how === 'visible') setVisibility('visible');
    else window.dispatchEvent(new Event('pageshow'));
    expect(sockets).toHaveLength(2);
  });

  it('sends no ping while the page is hidden and asks at once on return', () => {
    const connection = connect();
    join();
    setVisibility('hidden');
    connection.send({ type: 'resign' });
    deal();
    vi.advanceTimersByTime(20_000);
    expect(last().sent).not.toContain('ping');
    expect(sockets).toHaveLength(1);

    setVisibility('visible');
    expect(last().sent).toContain('ping');
    vi.advanceTimersByTime(5000);
    expect(sockets[0]!.closedWith).toBe(4001);
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
  });

  it('does not wait for a PONG while the page is hidden', () => {
    connect();
    join();
    vi.advanceTimersByTime(10_000);
    setVisibility('hidden');
    vi.advanceTimersByTime(20_000);
    expect(sockets).toHaveLength(1);
  });

  it.each(['pageshow', 'online'])('asks a live socket at once on %s', (event) => {
    connect();
    join();
    window.dispatchEvent(new Event(event));
    expect(last().sent.at(-1)).toBe('ping');
  });

  it('tells the server when the page is hidden', () => {
    connect();
    join();
    setVisibility('hidden');
    expect(last().sent.at(-1)).toEqual({ type: 'visibility', hidden: true });
    last().drop();
    vi.advanceTimersByTime(60_000);
    join();
    expect(last().sent).toEqual([{ type: 'join' }, { type: 'visibility', hidden: true }]);
  });

  it('does not come back after another page took over', () => {
    const connection = connect();
    join();
    last().drop(4000);
    window.dispatchEvent(new Event('online'));
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(1);
    expect(connection.get()).toMatchObject({ phase: 'refused', online: false });
    expect(connection.get().refusal).toBeUndefined();
  });

  it('keeps a finished game over when another page takes over', () => {
    const connection = connect();
    join();
    deal();
    const result = { scores: [3, 1], winners: [0 as const], reason: 'resign' as const };
    last().receive({ type: 'gameOver', result, startedAt: 1, endedAt: 2, ...noRematch });
    last().drop(4000);
    expect(connection.get()).toMatchObject({ phase: 'over', online: false, result });
  });

  it('connects a hidden page at most once a minute', () => {
    connect();
    join();
    setVisibility('hidden');
    for (let loss = 1; loss <= 3; loss += 1) {
      const madeAt = Date.now();
      last().drop();
      vi.advanceTimersByTime(madeAt + 59_999 - Date.now());
      expect(sockets).toHaveLength(loss);
      vi.advanceTimersByTime(1);
      expect(sockets).toHaveLength(loss + 1);
    }
  });

  it('counts the time of the invite link from the arrival', () => {
    vi.setSystemTime(1_000_000);
    const connection = connect();
    last().open();
    last().receive({
      type: 'joined',
      seat: 0,
      gameId: 'abc',
      pace: 'live',
      opponentName: null,
      linkMsLeft: 60_000,
    });
    expect(connection.get().linkEndsAt).toBe(1_060_000);
  });

  it.each([
    'room-full',
    'too-many-games',
    'expired',
    'account-deleted',
    'invite-declined',
    'invite-expired',
  ] as const)('is refused by %s', (code) => {
    const connection = connect();
    last().open();
    last().receive({ type: 'error', code, message: 'No.' });
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(1);
    expect(connection.get()).toMatchObject({ phase: 'refused', refusal: code });
  });

  it('keeps a finished game over when it has expired on return', () => {
    const connection = connect();
    join();
    deal();
    const result = { scores: [3, 1], winners: [0 as const], reason: 'resign' as const };
    last().receive({ type: 'gameOver', result, startedAt: 1, endedAt: 2, ...noRematch });
    last().drop();
    vi.advanceTimersByTime(500);
    last().open();
    last().receive({ type: 'error', code: 'expired', message: 'No.' });
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(2);
    expect(connection.get()).toMatchObject({ phase: 'over', online: false, view, result });
    expect(connection.get().refusal).toBeUndefined();
  });

  it('takes no second move until the server answers the first', () => {
    const connection = connect();
    join();
    deal();
    const draw = { type: 'act', action: { type: 'draw', source: 'pile' } } as const;
    expect(connection.send(draw)).toBe(true);
    expect(connection.send(draw)).toBe(false);
    deal();
    expect(connection.get().pending).toBe(true);
    deal({ ...view, pileCount: view.pileCount - 1 });
    expect(connection.get().pending).toBe(false);
    expect(connection.send(draw)).toBe(true);
    last().receive({ type: 'error', code: 'hand-full', message: 'Your hand is full' });
    expect(connection.get()).toMatchObject({ pending: false, error: 'Your hand is full' });
    expect(connection.send(draw)).toBe(true);
    expect(connection.get().error).toBeUndefined();
    last().drop();
    expect(connection.get().pending).toBe(false);
  });

  it('adds the test player to the address of the socket', () => {
    sessionStorage.setItem('fourfold.dev', 'Ben');
    onTestFinished(() => sessionStorage.clear());
    connect();
    expect(last().url).toBe('ws://localhost:3000/api/games/abc?dev=Ben');
  });

  it('keeps the connection after an error of a move', () => {
    const connection = connect();
    join();
    deal();
    last().receive({ type: 'error', code: 'not-your-turn', message: 'Wait.' });
    expect(connection.get()).toMatchObject({ phase: 'playing', online: true });
  });

  it('ignores a wrong frame and logs it once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const connection = connect();
    join();
    const before = connection.get();
    last().frame('not json');
    last().frame('{"type":"unknown"}');
    expect(connection.get()).toBe(before);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('gives false for send without a connection', () => {
    const connection = connect();
    expect(connection.send({ type: 'resign' })).toBe(false);
    join();
    expect(connection.send({ type: 'resign' })).toBe(true);
    last().drop();
    expect(connection.send({ type: 'resign' })).toBe(false);
  });

  it('stays away after close', () => {
    const connection = connect();
    join();
    connection.close();
    window.dispatchEvent(new Event('online'));
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(1);
    expect(connection.get().online).toBe(false);
  });
});
