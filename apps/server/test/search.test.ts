import { MyGames, SearchReply } from '@fourfold/protocol';
import { SELF, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addBlock } from '../src/blocks.js';
import { SEARCH_TTL_MS } from '../src/clock.js';
import {
  MATCH_RETRY_MS,
  keepOpening,
  matchmakerOf,
  openMatch,
  openingOf,
  wakeMatchmaker,
} from '../src/matchmaker.js';
import { MAX_OPEN_GAMES, claimOpenGame, listOpenGames } from '../src/openGames.js';
import * as push from '../src/push.js';
import { postSearch } from '../src/searchRoutes.js';
import { STRUCK_WAIT_MS, matchWaiting, startSearch } from '../src/searches.js';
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

beforeEach(async () => {
  setClock((now = START));
  for (const table of ['searches', 'blocks', 'open_games']) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  await env.DB.prepare('DROP TRIGGER IF EXISTS broken').run();
  await runInDurableObject(matchmakerOf(env), (_, state) => state.storage.deleteAlarm());
});

afterEach(() => vi.restoreAllMocks());

const call = (method: string, path: string, { cookie }: SignedIn, body?: object) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie, origin: ORIGIN },
    ...(body && { body: JSON.stringify(body) }),
  });

const search = (player: SignedIn) => call('POST', '/api/search', player);
const stop = (player: SignedIn) => call('DELETE', '/api/search', player);

async function waits(player: SignedIn) {
  const response = await search(player);
  expect(response.status).toBe(202);
  return SearchReply.parse(await response.json());
}

async function matches(player: SignedIn) {
  const response = await search(player);
  expect(response.status).toBe(201);
  const reply = SearchReply.parse(await response.json());
  return reply.state === 'matched' ? reply.gameId : '';
}

const gamesOf = async (player: SignedIn) =>
  MyGames.parse(await (await call('GET', '/api/me/games', player)).json());

const openIds = async ({ player }: SignedIn) =>
  (await listOpenGames(env.DB, player.id, now)).map((game) => game.gameId);

const searchesOf = async (player: SignedIn) => (await gamesOf(player)).searches;

const seated = async (gameId: string) =>
  (await readStorage(roomOf(gameId))).room!.seats.map((seat) => seat.playerId);

const players = (...names: string[]) => Promise.all(names.map((name) => signIn(now, name)));

async function strangers() {
  const [ana, bo] = await players('Ana', 'Bo');
  await waits(ana!);
  const gameId = await matches(bo!);
  return { ana: ana!, bo: bo!, gameId };
}

const alarmAt = () => runInDurableObject(matchmakerOf(env), (_, state) => state.storage.getAlarm());

async function fill({ player }: SignedIn, count: number) {
  for (let i = 0; i < count; i++) {
    expect(await claimOpenGame(env.DB, crypto.randomUUID(), player.id, now, 'relaxed')).toBe(true);
  }
}

async function claimed(player: SignedIn) {
  const id = env.GAME_ROOM.newUniqueId();
  const options = { struck: false, gameId: id.toString() };
  const result = await startSearch(env.DB, player.player.id, options, now);
  if (typeof result === 'string' || !('matched' in result)) throw new Error('no match');
  return { id, match: result.matched };
}

const withRoom = (
  fetchOf: (id: DurableObjectId) => (url: string, init: RequestInit) => unknown,
) => {
  const GAME_ROOM = {
    get: (id: DurableObjectId) => ({ fetch: fetchOf(id) }),
    idFromString: (id: string) => env.GAME_ROOM.idFromString(id),
    newUniqueId: () => env.GAME_ROOM.newUniqueId(),
  } as unknown as typeof env.GAME_ROOM;
  return { ...env, GAME_ROOM };
};

const brokenRoom = () =>
  withRoom(() => async (url) => new Response(null, { status: url.endsWith('/init') ? 500 : 204 }));

const roomThatLosesTheReply = () =>
  withRoom((id) => async (url, init) => {
    const response = await env.GAME_ROOM.get(id).fetch(url, init);
    return url.endsWith('/init') ? new Response(null, { status: 500 }) : response;
  });

describe('a search', () => {
  it('waits, and the next player gets one dealt Anytime game with them', async () => {
    const [ana, bo] = await players('Ana', 'Bo');

    expect(await waits(ana!)).toEqual({ state: 'waiting', endsAt: now + SEARCH_TTL_MS });
    expect(await searchesOf(ana!)).toEqual([{ endsAt: now + SEARCH_TTL_MS }]);
    advance(1000);
    const gameId = await matches(bo!);

    expect(await seated(gameId)).toEqual([ana!.player.id, bo!.player.id]);
    const { room, game } = await readStorage(roomOf(gameId));
    expect(room!.pace).toBe('relaxed');
    expect(game).toBeDefined();
    for (const [player, opponent] of [
      [ana!, 'Bo'],
      [bo!, 'Ana'],
    ] as const) {
      const games = await gamesOf(player);
      expect(games.searches).toEqual([]);
      expect(games.open).toMatchObject([{ gameId, opponent, pace: 'relaxed' }]);
    }
    const client = await connect(gameId, ana!);
    client.join();
    expect((await nextOf(client, 'joined')).opponentName).toBe('Bo');
    await nextOf(client, 'state');
    await vi.waitFor(async () => {
      const turns = [await gamesOf(ana!), await gamesOf(bo!)].map((g) => g.open[0]!.yourTurn);
      expect(turns.filter(Boolean)).toHaveLength(1);
    });
  });

  it('tells only the player who waited that an opponent is found', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const notified = vi.spyOn(push, 'notify');
    await waits(ana!);

    const gameId = await matches(bo!);

    expect(notified.mock.calls.map(([, playerId, notice]) => [playerId, notice])).toEqual([
      [ana!.player.id, { kind: 'match', from: 'Bo', gameId, pace: 'relaxed' }],
    ]);
  });

  it('is never against the own account, also from two devices', async () => {
    const [ana] = await players('Ana');

    const replies = await Promise.all([search(ana!), search(ana!)]);

    expect(replies.map((reply) => reply.status)).toEqual([202, 202]);
    expect(await searchesOf(ana!)).toHaveLength(1);
    expect(await openIds(ana!)).toEqual([]);
  });

  it('gives two searches at the same moment one game', async () => {
    const [ana, bo] = await players('Ana', 'Bo');

    const replies = await Promise.all([search(ana!), search(bo!)]);

    expect(replies.map((reply) => reply.status).sort()).toEqual([201, 202]);
    expect(await openIds(ana!)).toHaveLength(1);
    expect(await openIds(ana!)).toEqual(await openIds(bo!));
  });

  it.each([3, 11])('loses and doubles no search with %i at once', async (count) => {
    const many = await players(...Array.from({ length: count }, (_, i) => `P${i}`));

    await Promise.all(many.map(search));

    const games = await Promise.all(many.map(openIds));
    expect(games.map((ids) => ids.length).sort()).toEqual([0, ...Array<number>(count - 1).fill(1)]);
    expect(new Set(games.flat()).size).toBe((count - 1) / 2);
    const searching = await Promise.all(many.map(async (p) => (await searchesOf(p)).length));
    expect(searching).toEqual(games.map((ids) => 1 - ids.length));
  });

  it('takes somebody else before the last stranger who waits longer', async () => {
    const { ana, bo } = await strangers();
    const [cas] = await players('Cas');
    await waits(bo);
    advance(1000);
    await env.DB.prepare('INSERT INTO searches (player_id, asked_at, struck) VALUES (?, ?, 0)')
      .bind(cas!.player.id, now)
      .run();

    const gameId = await matches(ana);

    expect(await seated(gameId)).toEqual([cas!.player.id, ana.player.id]);
  });

  it('takes the last stranger when nobody else waits', async () => {
    const { ana, bo } = await strangers();
    await waits(bo);
    advance(1000);

    expect(await seated(await matches(ana))).toEqual([bo.player.id, ana.player.id]);
  });

  it('never matches a blocked pair, in either direction', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await addBlock(env.DB, ana!.player.id, bo!.player.id, now);

    await waits(bo!);
    await waits(ana!);

    for (const each of [ana!, bo!]) {
      expect(await matchWaiting(env.DB, each.player.id, 'x', now)).toBeNull();
      expect(await openIds(each)).toEqual([]);
    }
  });

  it.each(['by the game', 'by its id'])(
    'matches again after a block is taken back %s',
    async (way) => {
      const { ana, bo, gameId } = await strangers();
      expect((await call('POST', '/api/me/blocks', ana, { gameId })).status).toBe(204);
      await waits(bo);
      await waits(ana);

      if (way === 'by its id') {
        const { blocks } = await (
          await call('GET', '/api/me/blocks', ana)
        ).json<{ blocks: { id: string }[] }>();
        await call('DELETE', `/api/me/blocks/${blocks[0]!.id}`, ana);
      } else {
        await call('DELETE', '/api/me/blocks', ana, { gameId });
      }
      await runDurableObjectAlarm(matchmakerOf(env));

      expect(await openIds(ana)).toHaveLength(2);
    },
  );

  it('ends after 7 days', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);

    advance(SEARCH_TTL_MS);

    expect(await searchesOf(ana!)).toEqual([]);
    expect((await stop(ana!)).status).toBe(404);
    await waits(bo!);
  });

  it('can be stopped before a match', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);

    expect((await stop(ana!)).status).toBe(204);

    await waits(bo!);
    expect(await openIds(ana!)).toEqual([]);
    expect((await stop(ana!)).status).toBe(404);
  });

  it('counts as an open game, and needs a free place', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await fill(ana!, MAX_OPEN_GAMES - 1);
    await waits(ana!);

    expect(await claimOpenGame(env.DB, 'sixth', ana!.player.id, now, 'live')).toBe(false);
    await waits(ana!);
    await matches(bo!);
    expect(await openIds(ana!)).toHaveLength(MAX_OPEN_GAMES);
    const refused = await search(ana!);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'too-many-games' });
  });

  it('refuses a player at the limit who would match at once', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    await fill(bo!, MAX_OPEN_GAMES);

    expect((await search(bo!)).status).toBe(409);

    expect(await searchesOf(ana!)).toHaveLength(1);
  });

  it('refuses another site and a caller without a session', async () => {
    const [ana] = await players('Ana');
    const headers = { cookie: ana!.cookie, origin: 'https://elsewhere.example' };

    const foreign = await SELF.fetch(`${ORIGIN}/api/search`, { method: 'POST', headers });
    const anonymous = await SELF.fetch(`${ORIGIN}/api/search`, { method: 'POST' });

    expect([foreign.status, anonymous.status]).toEqual([403, 401]);
  });

  it('changes nothing when D1 fails half way', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    await env.DB.prepare(
      `CREATE TRIGGER broken BEFORE INSERT ON open_games BEGIN SELECT RAISE(ABORT, 'x'); END`,
    ).run();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect((await search(bo!)).status).toBe(503);

    expect(await searchesOf(ana!)).toHaveLength(1);
    expect(await searchesOf(bo!)).toEqual([]);
    expect(await openIds(ana!)).toEqual([]);
  });

  it.each(['a search', 'the Matchmaker'])(
    'takes back the match of %s when the reply of the database is lost',
    async (who) => {
      const [ana, bo] = await players('Ana', 'Bo');
      const batch = env.DB.batch.bind(env.DB);
      const loseReply = () =>
        vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (statements) => {
          await batch(statements);
          throw new Error('the reply is lost');
        });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      if (who === 'a search') {
        await waits(ana!);
        loseReply();
        expect((await postSearch(env, bo!.player, { waitUntil: () => {} })).status).toBe(503);
      } else {
        for (const { player } of [ana!, bo!]) {
          await env.DB.prepare(
            'INSERT INTO searches (player_id, asked_at, struck) VALUES (?, ?, 0)',
          )
            .bind(player.id, now)
            .run();
        }
        await wakeMatchmaker(env, now + MATCH_RETRY_MS);
        loseReply();
        await runDurableObjectAlarm(matchmakerOf(env));
      }
      const [lost] = await openIds(ana!);

      advance(MATCH_RETRY_MS);
      expect(await runDurableObjectAlarm(openingOf(env, lost!))).toBe(true);
      await runDurableObjectAlarm(matchmakerOf(env));

      const [gameId, ...more] = await openIds(ana!);
      expect(more).toEqual([]);
      expect(gameId).not.toBe(lost);
      expect(await openIds(bo!)).toEqual([gameId]);
      expect((await seated(gameId!)).sort()).toEqual([ana!.player.id, bo!.player.id].sort());
    },
  );

  it('takes back a stored match when no code after the batch runs', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    const batch = env.DB.batch.bind(env.DB);
    vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (statements) => {
      await batch(statements);
      return new Promise<never>(() => {});
    });
    void postSearch(env, bo!.player, { waitUntil: () => {} });
    const lost = await vi.waitFor(async () => {
      const [gameId] = await openIds(ana!);
      expect(gameId).toBeDefined();
      return gameId!;
    });

    advance(MATCH_RETRY_MS);
    expect(await runDurableObjectAlarm(openingOf(env, lost))).toBe(true);
    await runDurableObjectAlarm(matchmakerOf(env));

    const [gameId, ...more] = await openIds(ana!);
    expect(more).toEqual([]);
    expect(gameId).not.toBe(lost);
    expect(await openIds(bo!)).toEqual([gameId]);
    expect((await seated(gameId!)).sort()).toEqual([ana!.player.id, bo!.player.id].sort());
  });

  it('tries the take back of an opening again when D1 fails', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    const { id } = await claimed(bo!);
    const lost = id.toString();
    await keepOpening(env, lost);
    await env.DB.prepare(
      `CREATE TRIGGER broken BEFORE DELETE ON open_games BEGIN SELECT RAISE(ABORT, 'x'); END`,
    ).run();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    advance(MATCH_RETRY_MS);
    expect(await runDurableObjectAlarm(openingOf(env, lost))).toBe(true);
    expect(await openIds(ana!)).toEqual([lost]);
    expect(await searchesOf(ana!)).toEqual([]);

    await env.DB.prepare('DROP TRIGGER broken').run();
    advance(MATCH_RETRY_MS);
    expect(await runDurableObjectAlarm(openingOf(env, lost))).toBe(true);

    expect(await openIds(ana!)).toEqual([]);
    expect(await searchesOf(ana!)).toHaveLength(1);
    expect(await searchesOf(bo!)).toHaveLength(1);
    expect(await runDurableObjectAlarm(openingOf(env, lost))).toBe(false);
  });

  it('leaves a game with a room alone when the opening was not forgotten', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    const gameId = await matches(bo!);
    await keepOpening(env, gameId);

    advance(MATCH_RETRY_MS);
    expect(await runDurableObjectAlarm(openingOf(env, gameId))).toBe(true);

    expect(await openIds(ana!)).toEqual([gameId]);
    expect(await openIds(bo!)).toEqual([gameId]);
    expect(await searchesOf(ana!)).toEqual([]);
    expect(await runDurableObjectAlarm(openingOf(env, gameId))).toBe(false);
  });

  it('lets both wait again when the room cannot be made, and matches them later', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    advance(1000);
    const { id, match } = await claimed(bo!);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await openMatch(brokenRoom(), id, match, bo!.player.id)).toBe('waiting');

    expect(await searchesOf(ana!)).toEqual([{ endsAt: START + SEARCH_TTL_MS }]);
    expect(await searchesOf(bo!)).toEqual([{ endsAt: now + SEARCH_TTL_MS }]);
    expect([...(await openIds(ana!)), ...(await openIds(bo!))]).toEqual([]);
    expect(await alarmAt()).toBe(now + MATCH_RETRY_MS);

    advance(MATCH_RETRY_MS);
    expect(await runDurableObjectAlarm(matchmakerOf(env))).toBe(true);
    expect(await openIds(ana!)).toHaveLength(1);
    expect(await openIds(ana!)).toEqual(await openIds(bo!));
  });

  it('removes a room that was made before its failure', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    const { id, match } = await claimed(bo!);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await openMatch(roomThatLosesTheReply(), id, match, bo!.player.id)).toBe('waiting');

    const { keys, alarm } = await readStorage(roomOf(id.toString()));
    expect({ keys, alarm }).toEqual({ keys: [], alarm: null });
    expect(await searchesOf(ana!)).toHaveLength(1);
    expect(await searchesOf(bo!)).toHaveLength(1);
    expect([...(await openIds(ana!)), ...(await openIds(bo!))]).toEqual([]);
  });

  it('takes the match back later when D1 also fails at the take back', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    const { id, match } = await claimed(bo!);
    await env.DB.prepare(
      `CREATE TRIGGER broken BEFORE DELETE ON open_games BEGIN SELECT RAISE(ABORT, 'x'); END`,
    ).run();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await openMatch(brokenRoom(), id, match, bo!.player.id)).toBe('waiting');
    expect(await alarmAt()).toBe(now + MATCH_RETRY_MS);

    advance(MATCH_RETRY_MS);
    await runDurableObjectAlarm(matchmakerOf(env));
    expect(await openIds(ana!)).toEqual([id.toString()]);
    expect(await alarmAt()).toBe(now + MATCH_RETRY_MS);

    await env.DB.prepare('DROP TRIGGER broken').run();
    advance(MATCH_RETRY_MS);
    await runDurableObjectAlarm(matchmakerOf(env));

    const [gameId, ...more] = await openIds(ana!);
    expect(more).toEqual([]);
    expect(gameId).not.toBe(id.toString());
    expect(await openIds(bo!)).toEqual([gameId]);
    expect(await seated(gameId!)).toEqual([ana!.player.id, bo!.player.id]);
    expect(await alarmAt()).toBeNull();
  });

  it('tells both players of a match that the Matchmaker makes', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    for (const { player } of [ana!, bo!]) {
      await env.DB.prepare('INSERT INTO searches (player_id, asked_at, struck) VALUES (?, ?, 0)')
        .bind(player.id, now)
        .run();
    }
    const notified = vi.spyOn(push, 'notify');

    await wakeMatchmaker(env, now + MATCH_RETRY_MS);
    await runDurableObjectAlarm(matchmakerOf(env));

    const [gameId] = await openIds(ana!);
    const notice = { kind: 'match', gameId, pace: 'relaxed' };
    expect(notified.mock.calls.map(([, playerId, sent]) => [playerId, sent])).toEqual([
      [ana!.player.id, { ...notice, from: 'Bo' }],
      [bo!.player.id, { ...notice, from: 'Ana' }],
    ]);
  });

  it('answers that the player waits when the room cannot be made', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const player = { ...bo!.player };

    const response = await postSearch(brokenRoom(), player, { waitUntil: () => {} });

    expect(response.status).toBe(202);
    expect(await searchesOf(bo!)).toHaveLength(1);
  });

  it('sets up the room also when the player who asked is gone', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    advance(1000);
    const kept: Promise<unknown>[] = [];

    void postSearch(env, bo!.player, { waitUntil: (work) => void kept.push(work) });

    expect(await kept[0]).toMatchObject({ status: 201 });
    const [gameId] = await openIds(ana!);
    expect(await seated(gameId!)).toEqual([ana!.player.id, bo!.player.id]);
  });

  it('goes with a deleted account, and so does the note of the last stranger', async () => {
    const { ana, bo } = await strangers();
    await env.DB.prepare('DELETE FROM open_games').run();
    await waits(ana);

    expect((await call('DELETE', '/api/me', ana)).status).toBe(204);

    expect((await env.DB.prepare('SELECT * FROM searches').all()).results).toEqual([]);
    const row = await env.DB.prepare('SELECT last_stranger_id AS id FROM players WHERE id = ?')
      .bind(bo.player.id)
      .first();
    expect(row).toEqual({ id: null });
  });

  it('gives no player id in any reply', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const replies = [await search(ana!), await search(bo!)];
    replies.push(await call('GET', '/api/me/games', ana!));
    replies.push(await call('GET', '/api/me/games', bo!));

    const text = (await Promise.all(replies.map((reply) => reply.text()))).join();

    expect(text).not.toContain(ana!.player.id);
    expect(text).not.toContain(bo!.player.id);
  });
});

describe('strikes', () => {
  it('match players with 3 strikes with each other first', async () => {
    const [ana, bo, cas] = await players('Ana', 'Bo', 'Cas');
    await strike(bo!, START);
    await strike(cas!, START);
    await waits(ana!);
    advance(1000);
    await waits(bo!);

    expect(await seated(await matches(cas!))).toEqual([bo!.player.id, cas!.player.id]);
  });

  it('do not count below 3', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await strike(ana!, START, 2);
    await waits(ana!);

    await matches(bo!);
  });

  it('keep apart for 24 hours, then together, also when nobody comes', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await strike(ana!, START);
    await waits(ana!);
    await waits(bo!);
    expect(await alarmAt()).toBe(START + STRUCK_WAIT_MS);

    advance(STRUCK_WAIT_MS - 1);
    await runDurableObjectAlarm(matchmakerOf(env));
    expect(await openIds(ana!)).toEqual([]);
    expect(await alarmAt()).toBe(START + STRUCK_WAIT_MS);

    advance(1);
    await runDurableObjectAlarm(matchmakerOf(env));
    expect(await openIds(ana!)).toHaveLength(1);
    expect(await openIds(ana!)).toEqual(await openIds(bo!));
  });
});
