import { type LiveSearchMessage, PING, PONG, parseLiveSearchMessage } from '@fourfold/protocol';
import {
  SELF,
  evictDurableObject,
  runDurableObjectAlarm,
  runInDurableObject,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addBlock } from '../src/blocks.js';
import { liveMatchmakerOf } from '../src/matchmaker.js';
import * as openGames from '../src/openGames.js';
import * as playerStore from '../src/players.js';
import * as searchStore from '../src/searches.js';
import {
  ORIGIN,
  type SignedIn,
  connect,
  nextOf,
  readStorage,
  roomOf,
  setClock,
  signIn,
  strike,
} from './helpers.js';

const START = 1_900_000_000_000;

let now = START;
const advance = (ms: number) => setClock((now += ms));

const matchmaker = () => liveMatchmakerOf(env);
const alarm = () => runDurableObjectAlarm(matchmaker());
const stored = () =>
  runInDurableObject(matchmaker(), async (_, state) => ({
    keys: [...(await state.storage.list()).keys()],
    alarm: await state.storage.getAlarm(),
  }));

beforeEach(async () => {
  setClock((now = START));
  await runInDurableObject(matchmaker(), async (_, state) => {
    for (const ws of state.getWebSockets()) ws.close(1000);
    await state.storage.deleteAll();
    await state.storage.deleteAlarm();
  });
  await evictDurableObject(matchmaker());
  for (const table of ['searches', 'blocks', 'open_games']) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

const upgrade = ({ cookie }: SignedIn, origin = ORIGIN) =>
  SELF.fetch(`${ORIGIN}/api/search/live`, {
    headers: { Upgrade: 'websocket', Origin: origin, cookie },
  });

async function search(player: SignedIn) {
  const response = await upgrade(player);
  expect(response.status).toBe(101);
  const ws = response.webSocket!;
  const inbox: LiveSearchMessage[] = [];
  const waiting: ((message: LiveSearchMessage) => void)[] = [];
  let ponged: () => void = () => {};
  ws.addEventListener('message', (event) => {
    if (event.data === PONG) return ponged();
    const parsed = parseLiveSearchMessage(event.data as string);
    if (!parsed.ok) throw new Error(`not a search message: ${String(event.data)}`);
    const resolve = waiting.shift();
    if (resolve) resolve(parsed.value);
    else inbox.push(parsed.value);
  });
  const closed = new Promise<number>((resolve) => {
    ws.addEventListener('close', (event) => resolve(event.code));
  });
  ws.accept();
  return {
    inbox,
    closed,
    close: () => ws.close(1000),
    ping: () =>
      new Promise<void>((resolve) => {
        ponged = resolve;
        ws.send(PING);
      }),
    next: () =>
      new Promise<LiveSearchMessage>((resolve) => {
        const message = inbox.shift();
        if (message) resolve(message);
        else waiting.push(resolve);
      }),
  };
}

type Search = Awaited<ReturnType<typeof search>>;

async function waits(player: SignedIn) {
  const client = await search(player);
  expect(await client.next()).toMatchObject({ type: 'searching' });
  advance(1);
  return client;
}

async function matched(client: Search) {
  const message = await client.next();
  expect(message.type).toBe('matched');
  return (message as Extract<LiveSearchMessage, { type: 'matched' }>).gameId;
}

const players = (...names: string[]) => Promise.all(names.map((name) => signIn(now, name)));

async function pair() {
  const [ana, bo] = await players('Ana', 'Bo');
  const first = await waits(ana!);
  const second = await waits(bo!);
  const gameId = await matched(first);
  expect(await matched(second)).toBe(gameId);
  return { ana: ana!, bo: bo!, first, second, gameId };
}

const lose = ({ player }: SignedIn) =>
  runInDurableObject(matchmaker(), async (instance, state) => {
    const [ws] = state.getWebSockets(player.id);
    ws!.close(4001);
    await instance.webSocketClose(ws!, 1006);
  });

const seated = async (gameId: string) =>
  (await readStorage(roomOf(gameId))).room!.seats.map((seat) => seat.playerId);

const openIds = async ({ player }: SignedIn) =>
  (await openGames.listOpenGames(env.DB, player.id, now)).map((game) => game.gameId);

async function join(gameId: string, player: SignedIn) {
  const client = await connect(gameId, player);
  client.join();
  await nextOf(client, 'joined');
  return client;
}

const gone = (...searchers: SignedIn[]) =>
  vi.waitFor(async () => {
    const { keys } = await stored();
    for (const { player } of searchers) expect(keys).not.toContain(`search:${player.id}`);
  });

const alarmAt = (at: number) => vi.waitFor(async () => expect((await stored()).alarm).toBe(at));

async function fill({ player }: SignedIn) {
  for (let i = 0; i < openGames.MAX_OPEN_GAMES; i++) {
    expect(
      await openGames.claimOpenGame(env.DB, crypto.randomUUID(), player.id, now, 'relaxed'),
    ).toBe(true);
  }
}

describe('the upgrade of a live search', () => {
  it('needs a sign-in and the own origin', async () => {
    const [ana] = await players('Ana');

    expect((await upgrade({ ...ana!, cookie: '' })).status).toBe(401);
    expect((await upgrade(ana!, 'https://elsewhere.example')).status).toBe(403);
  });
});

describe('two live searches', () => {
  it('give one game among three at once, and the third waits', async () => {
    const three = await players('Ana', 'Bo', 'Cas');

    const clients = await Promise.all(three.map(search));

    await vi.waitFor(async () => {
      const games = await Promise.all(three.map(openIds));
      expect(games.map((ids) => ids.length).sort()).toEqual([0, 1, 1]);
      expect(new Set(games.flat()).size).toBe(1);
    });
    const types = async () => {
      await Promise.all(clients.map((client) => client.ping()));
      return clients.map((client) => client.inbox.map(({ type }) => type).join()).sort();
    };
    await vi.waitFor(async () =>
      expect(await types()).toEqual(['searching', 'searching,matched', 'searching,matched']),
    );
  });

  it('give one game that both can join', async () => {
    const { ana, bo, first, second, gameId } = await pair();

    expect(await seated(gameId)).toEqual([ana.player.id, bo.player.id]);
    expect((await readStorage(roomOf(gameId))).room!.pace).toBe('live');
    expect(await openIds(ana)).toEqual([gameId]);
    expect(await openIds(bo)).toEqual([gameId]);

    const a = await join(gameId, ana);
    const b = await join(gameId, bo);
    await nextOf(a, 'state');
    await nextOf(b, 'state');

    advance(15_000);
    await alarm();
    expect(await Promise.all([first.closed, second.closed])).toEqual([1000, 1000]);
    await gone(ana, bo);
    expect(await openIds(ana)).toEqual([gameId]);
    expect((await stored()).alarm).toBeNull();
  });

  it('that start at the same moment get one game', async () => {
    const [ana, bo] = await players('Ana', 'Bo');

    const [first, second] = await Promise.all([search(ana!), search(bo!)]);
    await first.next();
    await second.next();

    expect(await matched(first)).toBe(await matched(second));
    expect(await openIds(ana!)).toHaveLength(1);
  });

  it('do not meet when one blocked the other', async () => {
    const [ana, bo, cas] = await players('Ana', 'Bo', 'Cas');
    await addBlock(env.DB, bo!.player.id, ana!.player.id, now);
    const a = await waits(ana!);
    await waits(bo!);
    const c = await waits(cas!);

    const gameId = await matched(c);

    expect(await seated(gameId)).toEqual([ana!.player.id, cas!.player.id]);
    await matched(a);
  });

  it('take somebody else than the last stranger', async () => {
    const { ana, bo, gameId } = await pair();
    await join(gameId, ana);
    await join(gameId, bo);
    advance(15_000);
    await alarm();
    await gone(ana, bo);
    const [cas] = await players('Cas');
    for (const [a, b] of [
      [ana, bo],
      [ana, cas!],
      [bo, cas!],
    ]) {
      await addBlock(env.DB, a!.player.id, b!.player.id, now);
    }
    const a = await waits(ana);
    const b = await waits(bo);
    const c = await waits(cas!);
    await env.DB.prepare('DELETE FROM blocks').run();
    await alarm();

    expect(await seated(await matched(a))).toEqual([ana.player.id, cas!.player.id]);
    await matched(c);
    expect(b.inbox).toEqual([]);
  });

  it('match a player with strikes with everybody after 20 seconds', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await strike(ana!, START);
    const a = await waits(ana!);
    const b = await waits(bo!);
    await alarmAt(START + 20_000);
    expect(a.inbox).toEqual([]);

    advance(20_000);
    await alarm();

    expect(await matched(a)).toBe(await matched(b));
  });
});

describe('a search alone', () => {
  it('hears after 60 seconds that nobody is there, once, and waits on', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const a = await waits(ana!);
    await alarmAt(START + 60_000);
    advance(59_998);
    await alarm();
    expect(a.inbox).toEqual([]);

    advance(1);
    await alarm();
    expect(await a.next()).toEqual({ type: 'nobody' });

    advance(60_000);
    await alarm();
    expect(a.inbox).toEqual([]);

    const b = await waits(bo!);
    expect(await matched(a)).toBe(await matched(b));
  });

  it('ends as soon as its page closes it', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const a = await waits(ana!);

    a.close();
    await gone(ana!);
    const b = await waits(bo!);

    expect(b.inbox).toEqual([]);
    expect(await openIds(bo!)).toEqual([]);
  });

  it('keeps its place when a lost connection comes back within a minute', async () => {
    const [ana] = await players('Ana');
    await waits(ana!);

    await lose(ana!);
    advance(59_000);
    const again = await search(ana!);

    expect(await again.next()).toEqual({ type: 'searching', waitedMs: 59_001 });
  });

  it('loses its place after a minute without a connection', async () => {
    const [ana] = await players('Ana');
    await waits(ana!);

    await lose(ana!);
    advance(60_000);
    await alarm();

    await gone(ana!);
    expect((await stored()).alarm).toBeNull();
    const again = await search(ana!);
    expect(await again.next()).toEqual({ type: 'searching', waitedMs: 0 });
  });

  it('that closes just before a match gives no game', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const a = await waits(ana!);
    const claim = openGames.claimMatch;
    let claiming = false;
    let closed = false;
    let claimed = false;
    vi.spyOn(openGames, 'claimMatch').mockImplementationOnce(async (...args) => {
      claiming = true;
      await vi.waitFor(() => expect(closed).toBe(true));
      const ok = await claim(...args);
      claimed = true;
      return ok;
    });

    const b = await waits(bo!);
    await vi.waitFor(() => expect(claiming).toBe(true));
    a.close();
    await gone(ana!);
    closed = true;
    await vi.waitFor(async () => {
      expect(claimed).toBe(true);
      expect((await stored()).keys).toEqual([`search:${bo!.player.id}`]);
      expect(await openIds(bo!)).toEqual([]);
    });
    expect(b.inbox).toEqual([]);
  });
});

describe('a match that does not start', () => {
  it('keeps its game for a player whose connection is lost', async () => {
    const { ana, gameId } = await pair();

    await lose(ana);
    const again = await search(ana);

    expect(await matched(again)).toBe(gameId);
    expect(await openIds(ana)).toEqual([gameId]);
  });

  it('leaves who joined with the time waited, and ends the other search', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const a = await waits(ana!);
    advance(5000);
    const b = await waits(bo!);
    const gameId = await matched(a);
    await matched(b);
    const client = await join(gameId, ana!);

    advance(15_000);
    await alarm();

    expect(await a.next()).toEqual({ type: 'searching', waitedMs: 20_002 });
    expect(await b.next()).toEqual({ type: 'refused', code: 'not-joined' });
    expect(await nextOf(client, 'error')).toMatchObject({ code: 'expired' });
    expect([await openIds(ana!), await openIds(bo!)]).toEqual([[], []]);
    const saved = await env.DB.prepare(
      'SELECT COUNT(*) AS games FROM game_players WHERE player_id IN (?, ?)',
    )
      .bind(ana!.player.id, bo!.player.id)
      .first();
    expect(saved).toEqual({ games: 0 });

    advance(39_998);
    await alarm();
    expect(await a.next()).toEqual({ type: 'nobody' });
  });

  it('gives the same result when the reply of its join check was lost', async () => {
    const { ana, bo, first, second, gameId } = await pair();
    await join(gameId, ana);
    const check = async () =>
      (await roomOf(gameId).fetch('https://room/join-check', { method: 'POST' })).json();
    expect(await check()).toEqual({ started: false, joined: [ana.player.id] });

    advance(15_000);
    await alarm();

    expect(await first.next()).toMatchObject({ type: 'searching' });
    expect(await second.next()).toEqual({ type: 'refused', code: 'not-joined' });
    expect(await openIds(bo)).toEqual([]);

    await runDurableObjectAlarm(roomOf(gameId));
    expect((await readStorage(roomOf(gameId))).keys).toEqual([]);
  });

  it('ends both searches when nobody joined', async () => {
    const { ana, bo, first, second } = await pair();

    advance(15_000);
    await alarm();

    for (const client of [first, second]) {
      expect(await client.next()).toEqual({ type: 'refused', code: 'not-joined' });
    }
    expect([await openIds(ana), await openIds(bo)]).toEqual([[], []]);
    await gone(ana, bo);
  });

  it('is checked again soon when its join check fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { ana, bo, first, second, gameId } = await pair();
    await join(gameId, ana);
    await join(gameId, bo);
    vi.spyOn(searchStore, 'rememberStrangers').mockRejectedValueOnce(new Error('D1 is away'));

    advance(15_000);
    await alarm();
    expect((await stored()).alarm).toBe(now + 5000);
    expect((await stored()).keys).toContain(`match:${gameId}`);

    advance(5000);
    await alarm();

    expect(await Promise.all([first.closed, second.closed])).toEqual([1000, 1000]);
    await gone(ana, bo);
    expect((await stored()).keys).toEqual([]);
  });

  it('is tried again soon when its room cannot be set up', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const claim = openGames.claimMatch;
    vi.spyOn(openGames, 'claimMatch').mockImplementationOnce(async (...args) => {
      vi.spyOn(playerStore, 'getPlayer').mockRejectedValueOnce(new Error('D1 is away'));
      return claim(...args);
    });
    const [ana, bo] = await players('Ana', 'Bo');
    const a = await waits(ana!);
    const b = await waits(bo!);
    await vi.waitFor(async () => expect((await stored()).alarm).toBeLessThanOrEqual(now + 5000));
    expect([await openIds(ana!), await openIds(bo!)]).toEqual([[], []]);
    expect([a.inbox, b.inbox]).toEqual([[], []]);

    advance(5000);
    await alarm();

    expect(await matched(a)).toBe(await matched(b));
  });
});

describe('one live search per player', () => {
  it('is replaced by a second page, which keeps the time waited', async () => {
    const [ana] = await players('Ana');
    const phone = await waits(ana!);
    advance(10_000);

    const laptop = await search(ana!);

    expect(await laptop.next()).toEqual({ type: 'searching', waitedMs: 10_001 });
    expect(await phone.next()).toEqual({ type: 'refused', code: 'replaced' });
    expect(await phone.closed).toBe(4000);
    expect((await stored()).keys).toEqual([`search:${ana!.player.id}`]);
  });
});

describe('the limit of open games', () => {
  it('tries again at once when a place is free again after a refused claim', async () => {
    const claim = vi.spyOn(openGames, 'claimMatch').mockResolvedValueOnce(false);
    const [ana, bo] = await players('Ana', 'Bo');
    const a = await waits(ana!);

    const b = await waits(bo!);

    expect(await matched(a)).toBe(await matched(b));
    expect(claim).toHaveBeenCalledTimes(2);
  });

  it('refuses a live search at the limit', async () => {
    const [ana] = await players('Ana');
    await fill(ana!);

    const a = await search(ana!);

    expect(await a.next()).toEqual({ type: 'refused', code: 'too-many-games' });
    expect(await a.closed).toBe(4000);
  });

  it('that a search reaches meanwhile leaves the other one waiting', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const a = await waits(ana!);
    await fill(ana!);

    const b = await waits(bo!);

    expect(await a.next()).toEqual({ type: 'refused', code: 'too-many-games' });
    expect(await openIds(bo!)).toEqual([]);
    expect(b.inbox).toEqual([]);
  });
});

describe('a search that cannot go on', () => {
  it('is refused when the database fails on connect', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const [ana] = await players('Ana');
    vi.spyOn(openGames, 'countOpenGames').mockRejectedValueOnce(new Error('D1 is away'));

    const a = await search(ana!);

    expect(await a.next()).toEqual({ type: 'refused', code: 'unavailable' });
    expect(await a.closed).toBe(4000);
  });

  it('is refused and dropped when the account is gone', async () => {
    const [ana] = await players('Ana');
    const a = await waits(ana!);
    await alarmAt(START + 60_000);
    await playerStore.deletePlayer(env.DB, ana!.player.id, now);

    await alarm();

    expect(await a.next()).toEqual({ type: 'refused', code: 'unavailable' });
    expect(await a.closed).toBe(4000);
    await gone(ana!);
  });
});

describe('a restart', () => {
  it('that keeps the sockets keeps the search', async () => {
    const [ana] = await players('Ana');
    const a = await waits(ana!);
    await alarmAt(START + 60_000);
    await evictDurableObject(matchmaker(), { webSockets: 'hibernate' });

    advance(60_000);
    await alarm();

    expect(await a.next()).toEqual({ type: 'nobody' });
  });

  it('that closes them keeps the place for when the page connects again', async () => {
    const [ana] = await players('Ana');
    await waits(ana!);
    env.CF_VERSION.id = 'next-version';
    await evictDurableObject(matchmaker(), { webSockets: 'close' });
    advance(30_000);

    const again = await search(ana!);

    expect(await again.next()).toEqual({ type: 'searching', waitedMs: 30_001 });
  });
});
