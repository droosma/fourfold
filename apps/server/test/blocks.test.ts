import { SELF, runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';

import { MyBlocks, MyFriends, MyGames } from '@fourfold/protocol';

import { changeBlock } from '../src/blockRoutes.js';
import { MAX_BLOCKS, addBlock, hasBlocked } from '../src/blocks.js';
import { REMATCH_RETRY_MS } from '../src/clock.js';
import { MAX_REQUESTS } from '../src/friends.js';
import { listOpenGames } from '../src/openGames.js';
import {
  ORIGIN,
  type SignedIn,
  connect,
  dealtRoom,
  nextOf,
  readStorage,
  setClock,
  signIn,
  untilSaved,
} from './helpers.js';

const call = (
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  { cookie }: { cookie: string },
  body?: unknown,
  origin = ORIGIN,
) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie, origin },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

const block = (gameId: string, player: SignedIn) =>
  call('POST', '/api/me/blocks', player, { gameId });
const unblock = (gameId: string, player: SignedIn) =>
  call('DELETE', '/api/me/blocks', player, { gameId });
const ask = (gameId: string, player: SignedIn) =>
  call('POST', `/api/games/${gameId}/friend`, player);
const blocksOf = async (player: SignedIn) =>
  MyBlocks.parse(await (await call('GET', '/api/me/blocks', player)).json()).blocks;
const friendsOf = async (player: SignedIn) =>
  MyFriends.parse(await (await call('GET', '/api/me/friends', player)).json());
const rematchesOf = async (player: SignedIn) =>
  MyGames.parse(await (await call('GET', '/api/me/games', player)).json()).rematches;

const reply = async (response: Response) => ({
  status: response.status,
  body: await response.text(),
});

async function seenBy(gameId: string, player: SignedIn) {
  return [
    await reply(await call('GET', `/api/games/${gameId}/friend`, player)),
    await reply(await ask(gameId, player)),
    await reply(await call('GET', `/api/games/${gameId}/friend`, player)),
    await reply(await call('GET', '/api/me/friends', player)),
    await reply(await call('GET', '/api/me/blocks', player)),
  ];
}

const START = 1_900_000_000_000;
const rematch = JSON.stringify({ type: 'rematch' });

async function finishedRoom() {
  const room = await dealtRoom();
  room.clients[0]!.send(JSON.stringify({ type: 'resign' }));
  for (const client of room.clients) {
    await nextOf(client, 'events');
    await nextOf(client, 'state');
    await nextOf(client, 'gameOver');
  }
  await untilSaved(room.stub);
  return room;
}

async function joinAgain(gameId: string, player: SignedIn) {
  const client = await connect(gameId, player);
  client.join();
  await nextOf(client, 'joined');
  await nextOf(client, 'state');
  return nextOf(client, 'gameOver');
}

async function fillBlocks({ player }: SignedIn, count: number) {
  const others = Array.from({ length: count }, () => crypto.randomUUID());
  await env.DB.batch(
    others.flatMap((other) => [
      env.DB.prepare("INSERT INTO players (id, name, created_at) VALUES (?, 'P', 0)").bind(other),
      env.DB.prepare(
        'INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 0)',
      ).bind(player.id, other),
    ]),
  );
}

describe('a blocked player', () => {
  it('gets the same answers as before a block', async () => {
    const control = await finishedRoom();
    const blocked = await finishedRoom();
    expect((await block(blocked.gameId, blocked.players[1])).status).toBe(204);

    expect(await seenBy(blocked.gameId, blocked.players[0])).toEqual(
      await seenBy(control.gameId, control.players[0]),
    );
    expect(await friendsOf(blocked.players[1])).toEqual({ friends: [], requests: [] });
  });

  it('gets the same answer as before at the limit of requests', async () => {
    const { gameId, players } = await finishedRoom();
    const [ana, bo] = players;
    await block(gameId, bo);
    const others = Array.from({ length: MAX_REQUESTS }, () => crypto.randomUUID());
    await env.DB.batch(
      others.flatMap((other) => [
        env.DB.prepare("INSERT INTO players (id, name, created_at) VALUES (?, 'P', 0)").bind(other),
        env.DB.prepare(
          "INSERT INTO friendships (id, asker_id, asked_id, asked_at, state) VALUES (?, ?, ?, 0, 'asked')",
        ).bind(crypto.randomUUID(), ana.player.id, other),
      ]),
    );

    expect(await reply(await ask(gameId, ana))).toEqual({
      status: 409,
      body: JSON.stringify({ error: 'too-many-requests', player: 'you' }),
    });
  });

  it('asks for a rematch that the blocker does not see', async () => {
    const room = await finishedRoom();
    const [ana, bo] = room.players;
    await block(room.gameId, bo);

    room.clients[0]!.send(rematch);

    expect((await nextOf(room.clients[0]!, 'gameOver')).rematchVotes).toEqual([true, false]);
    expect((await nextOf(room.clients[1]!, 'gameOver')).rematchVotes).toEqual([false, false]);
    expect(await rematchesOf(bo)).toEqual([]);
    expect((await call('POST', `/api/games/${room.gameId}/rematch`, bo)).status).toBe(404);
    expect((await call('DELETE', `/api/games/${room.gameId}/rematch`, bo)).status).toBe(404);
    expect(await rematchesOf(ana)).toEqual([]);
  });

  it('gets a rematch when the blocker votes after it', async () => {
    const room = await finishedRoom();
    await block(room.gameId, room.players[1]);
    room.clients[0]!.send(rematch);
    for (const client of room.clients) {
      await nextOf(client, 'gameOver');
    }

    room.clients[1]!.send(rematch);

    const [ana, bo] = [
      await nextOf(room.clients[0]!, 'gameOver'),
      await nextOf(room.clients[1]!, 'gameOver'),
    ];
    expect(ana.rematchVotes).toEqual([true, true]);
    expect(ana.rematchGameId).not.toBeNull();
    expect(bo).toEqual(ana);
  });

  it('sees the rematch request of the blocker', async () => {
    const room = await finishedRoom();
    const [ana, bo] = room.players;
    await block(room.gameId, bo);

    room.clients[1]!.send(rematch);

    for (const client of room.clients) {
      expect((await nextOf(client, 'gameOver')).rematchVotes).toEqual([false, true]);
    }
    await vi.waitFor(async () => expect(await rematchesOf(ana)).toHaveLength(1));
  });
});

describe('a block', () => {
  it.each([0, 1] as const)('ends the friendship that seat %i asked for', async (asker) => {
    const { gameId, players } = await finishedRoom();
    await ask(gameId, players[asker]);
    await ask(gameId, players[asker === 0 ? 1 : 0]);

    await block(gameId, players[1]);

    for (const player of players) {
      expect(await friendsOf(player)).toEqual({ friends: [], requests: [] });
    }
  });

  async function blockedWhileWaiting() {
    const room = await finishedRoom();
    const [ana, bo] = room.players;
    await ask(room.gameId, ana);
    room.clients[0]!.send(rematch);
    await vi.waitFor(async () => expect(await rematchesOf(bo)).toHaveLength(1));
    await block(room.gameId, bo);
    return room;
  }

  it('removes a request and a rematch request that wait', async () => {
    const room = await blockedWhileWaiting();
    const [, bo] = room.players;

    expect((await friendsOf(bo)).requests).toEqual([]);
    expect(await rematchesOf(bo)).toEqual([]);
    expect((await joinAgain(room.gameId, bo)).rematchVotes).toEqual([false, false]);
  });

  it.each(['POST', 'DELETE'] as const)(
    'refuses %s of a rematch request that waited at the block',
    async (method) => {
      const room = await blockedWhileWaiting();
      const [, bo] = room.players;

      const response = await call(method, `/api/games/${room.gameId}/rematch`, bo);

      expect(response.status).toBe(404);
    },
  );

  it('keeps a running game going', async () => {
    const room = await dealtRoom();
    const [, bo] = room.players;
    expect((await block(room.gameId, bo)).status).toBe(204);

    room.clients[0]!.send(JSON.stringify({ type: 'resign' }));

    for (const client of room.clients) {
      await nextOf(client, 'events');
      await nextOf(client, 'state');
      expect((await nextOf(client, 'gameOver')).result.reason).toBe('resign');
    }
  });

  it('stops the blocker from asking to be friends', async () => {
    const { gameId, players } = await finishedRoom();
    await block(gameId, players[1]);

    expect(await reply(await ask(gameId, players[1]))).toEqual({
      status: 409,
      body: JSON.stringify({ error: 'blocked' }),
    });
  });

  it('is listed by name and taken back by game or by id, only by the blocker', async () => {
    const { gameId, players } = await finishedRoom();
    const [ana, bo] = players;
    await block(gameId, bo);
    await block(gameId, bo);
    const [item, ...rest] = await blocksOf(bo);
    expect(rest).toEqual([]);
    expect(item).toMatchObject({ name: 'Ana' });
    expect(JSON.stringify(item)).not.toContain(ana.player.id);
    expect(await hasBlocked(env.DB, bo.player.id, ana.player.id)).toBe(true);

    expect((await call('DELETE', `/api/me/blocks/${item!.id}`, ana)).status).toBe(404);
    expect((await call('DELETE', `/api/me/blocks/${item!.id}`, bo)).status).toBe(204);
    expect(await blocksOf(bo)).toEqual([]);

    await block(gameId, bo);
    expect((await unblock(gameId, bo)).status).toBe(204);
    expect(await hasBlocked(env.DB, bo.player.id, ana.player.id)).toBe(false);
  });

  it('is refused above 200', async () => {
    const { gameId, players } = await finishedRoom();
    const [ana, bo] = players;
    await fillBlocks(bo, MAX_BLOCKS - 1);
    expect((await block(gameId, bo)).status).toBe(204);
    expect((await block(gameId, bo)).status).toBe(204);
    await unblock(gameId, bo);
    await fillBlocks(bo, 1);

    expect(await reply(await block(gameId, bo))).toEqual({
      status: 409,
      body: JSON.stringify({ error: 'too-many-blocks' }),
    });
    expect(await addBlock(env.DB, bo.player.id, ana.player.id, 0)).toBe('too-many-blocks');
  });

  it.each(['POST', 'DELETE'] as const)(
    'answers %s with player-gone when the other account is deleted',
    async (method) => {
      const { gameId, players } = await finishedRoom();
      const [ana, bo] = players;
      expect((await call('DELETE', '/api/me', ana)).status).toBe(204);

      expect(await reply(await call(method, '/api/me/blocks', bo, { gameId }))).toEqual({
        status: 409,
        body: JSON.stringify({ error: 'player-gone' }),
      });
    },
  );

  it('needs a seat, a session, the own origin and a game id', async () => {
    const { gameId, players } = await finishedRoom();
    const stranger = await signIn();

    expect((await block(gameId, stranger)).status).toBe(404);
    expect((await call('POST', '/api/me/blocks', players[0], {})).status).toBe(400);
    expect((await call('GET', '/api/me/blocks', { cookie: '' })).status).toBe(401);
    for (const [method, path] of [
      ['POST', '/api/me/blocks'],
      ['DELETE', '/api/me/blocks'],
      ['DELETE', '/api/me/blocks/x'],
    ] as const) {
      const response = await call(method, path, players[0], { gameId }, 'https://evil.test');
      expect(response.status).toBe(403);
    }
  });
});

describe('a rematch vote from before a block', () => {
  async function votedRoom() {
    const room = await finishedRoom();
    room.clients[0]!.send(rematch);
    for (const client of room.clients) {
      await nextOf(client, 'gameOver');
    }
    await vi.waitFor(async () => expect(await rematchesOf(room.players[1])).toHaveLength(1));
    return room;
  }

  const accept = (gameId: string, player: SignedIn) =>
    call('POST', `/api/games/${gameId}/rematch`, player);

  const openGamesOf = async ({ player }: SignedIn) =>
    (await listOpenGames(env.DB, player.id, Date.now())).length;

  async function expectOver(room: Awaited<ReturnType<typeof votedRoom>>) {
    const [ana, bo] = room.players;
    expect(await rematchesOf(bo)).toEqual([]);
    expect(await reply(await accept(room.gameId, bo))).toEqual({
      status: 404,
      body: '{"error":"no-rematch"}',
    });
    expect(await openGamesOf(ana)).toBe(0);
    expect(await openGamesOf(bo)).toBe(0);
  }

  it('is over for the other player, as after its time', async () => {
    const room = await votedRoom();

    expect((await block(room.gameId, room.players[0])).status).toBe(204);

    for (const client of room.clients) {
      const result = await nextOf(client, 'gameOver');
      expect(result).toMatchObject({ rematchVotes: [false, false], rematchGameId: null });
      expect(result).not.toHaveProperty('rematchRefused');
    }
    await expectOver(room);
  });

  it('opens no game when the other player then votes over the socket', async () => {
    const room = await votedRoom();
    await block(room.gameId, room.players[0]);
    const bo = await connect(room.gameId, room.players[1]);
    bo.join();
    await nextOf(bo, 'joined');
    await nextOf(bo, 'state');
    await nextOf(bo, 'gameOver');

    bo.send(rematch);

    expect(await nextOf(bo, 'gameOver')).toMatchObject({
      rematchVotes: [false, true],
      rematchGameId: null,
    });
    expect((await readStorage(room.stub)).room!.rematch!.gameId).toBeUndefined();
  });

  it('does not come back after an unblock', async () => {
    const room = await votedRoom();
    await block(room.gameId, room.players[0]);

    expect((await unblock(room.gameId, room.players[0])).status).toBe(204);

    await expectOver(room);
    expect((await joinAgain(room.gameId, room.players[1])).rematchVotes).toEqual([false, false]);
  });

  it('is taken back by a block from another game of the two', async () => {
    const room = await votedRoom();
    const [ana, bo] = room.players;
    const { gameId } = await (await call('POST', '/api/games', ana)).json<{ gameId: string }>();
    const clients = [];
    for (const player of [ana, bo]) {
      const client = await connect(gameId, player);
      client.join();
      await nextOf(client, 'joined');
      clients.push(client);
    }
    await env.DB.prepare('DELETE FROM rematch_invites').run();

    expect((await block(gameId, ana)).status).toBe(204);

    expect((await readStorage(room.stub)).room!.rematch).toBeUndefined();
  });

  it('opens no game at the next try after the database failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setClock(START);
    const room = await votedRoom();
    await env.DB.exec('ALTER TABLE open_games RENAME TO open_games_gone');
    try {
      expect((await accept(room.gameId, room.players[1])).status).toBe(503);
    } finally {
      await env.DB.exec('ALTER TABLE open_games_gone RENAME TO open_games');
    }

    await block(room.gameId, room.players[0]);
    setClock(START + REMATCH_RETRY_MS);
    await runDurableObjectAlarm(room.stub);

    await expectOver(room);
  });

  it('leaves no block when it cannot be taken back', async () => {
    const room = await votedRoom();
    const [ana, bo] = room.players;
    const request = new Request(`${ORIGIN}/api/me/blocks`, {
      method: 'POST',
      body: JSON.stringify({ gameId: room.gameId }),
    });
    await env.DB.exec('ALTER TABLE game_players RENAME COLUMN ended_at TO ended_at_gone');
    try {
      await expect(changeBlock(request, env, ana.player, true)).rejects.toThrow('ended_at');
    } finally {
      await env.DB.exec('ALTER TABLE game_players RENAME COLUMN ended_at_gone TO ended_at');
    }
    expect(await hasBlocked(env.DB, ana.player.id, bo.player.id)).toBe(false);

    expect((await block(room.gameId, ana)).status).toBe(204);

    await expectOver(room);
  });

  it('stays when the block is refused at the limit', async () => {
    const room = await votedRoom();
    await fillBlocks(room.players[0], MAX_BLOCKS);

    expect((await block(room.gameId, room.players[0])).status).toBe(409);

    expect((await readStorage(room.stub)).room!.rematch!.votes).toEqual([true, false]);
  });

  it('leaves a new game alone that has started', async () => {
    const room = await votedRoom();
    const [ana, bo] = room.players;
    const { gameId } = await (await accept(room.gameId, bo)).json<{ gameId: string }>();

    expect((await block(room.gameId, ana)).status).toBe(204);

    expect((await readStorage(room.stub)).room!.rematch!.gameId).toBe(gameId);
    expect(await openGamesOf(ana)).toBe(1);
    expect(await openGamesOf(bo)).toBe(1);
  });
});
