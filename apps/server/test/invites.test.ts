import { SELF, runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AlreadyInvited, MyGames, type Pace } from '@fourfold/protocol';

import { JOIN_WAIT_MS, RELAXED_LINK_MS } from '../src/clock.js';
import { askFriend, removeFriend } from '../src/friends.js';
import { MAX_OPEN_GAMES, claimOpenGame, listOpenGames } from '../src/openGames.js';
import { deletePlayer } from '../src/players.js';
import {
  ORIGIN,
  type SignedIn,
  connect,
  createRoom,
  dealtRoom,
  nextOf,
  readStorage,
  roomOf,
  setClock,
  signIn,
  untilSaved,
} from './helpers.js';

const START = 1_900_000_000_000;

afterEach(() => vi.restoreAllMocks());

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM game_invites').run();
});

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

const create = (player: SignedIn, friendshipId: string, pace: Pace = 'live') =>
  call('POST', '/api/games', player, { pace, friendshipId });
const accept = (gameId: string, player: { cookie: string }, origin?: string) =>
  call('POST', `/api/games/${gameId}/invite`, player, undefined, origin);
const end = (gameId: string, player: { cookie: string }, origin?: string) =>
  call('DELETE', `/api/games/${gameId}/invite`, player, undefined, origin);

const gamesOf = async (player: SignedIn) =>
  MyGames.parse(await (await call('GET', '/api/me/games', player)).json());
const invitesOf = async (player: SignedIn) => (await gamesOf(player)).invites;

const openIds = async ({ player }: SignedIn) =>
  (await listOpenGames(env.DB, player.id, Date.now())).map((game) => game.gameId);

const inviteRows = async () =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM game_invites').first<{ n: number }>())!.n;

async function befriend(ana: SignedIn, bo: SignedIn) {
  await askFriend(env.DB, ana.player.id, bo.player.id, 0);
  await askFriend(env.DB, bo.player.id, ana.player.id, 0);
  const row = await env.DB.prepare('SELECT id FROM friendships WHERE asker_id = ?')
    .bind(ana.player.id)
    .first<{ id: string }>();
  return row!.id;
}

async function friends() {
  const ana = await signIn(Date.now(), 'Ana');
  const bo = await signIn(Date.now(), 'Bo');
  return { ana, bo, friendshipId: await befriend(ana, bo) };
}

async function join(gameId: string, player: SignedIn) {
  const client = await connect(gameId, player);
  client.join();
  return client;
}

async function invited(pace: Pace = 'live') {
  setClock(START);
  const two = await friends();
  const response = await create(two.ana, two.friendshipId, pace);
  expect(response.status).toBe(201);
  const { gameId } = await response.json<{ gameId: string }>();
  const host = await join(gameId, two.ana);
  await nextOf(host, 'joined');
  return { ...two, gameId, host };
}

type Invited = Awaited<ReturnType<typeof invited>>;

async function expectOver({ host, ana, gameId }: Invited, code: string) {
  expect(await nextOf(host, 'error')).toMatchObject({ code });
  expect(await host.closed).toBe(1008);
  expect(await openIds(ana)).toEqual([]);
  expect(await inviteRows()).toBe(0);
  expect((await readStorage(roomOf(gameId))).keys).toEqual([]);
  expect((await gamesOf(ana)).finished).toEqual([]);
}

async function fill({ player }: SignedIn) {
  for (let place = 0; place < MAX_OPEN_GAMES; place += 1) {
    await claimOpenGame(env.DB, crypto.randomUUID(), player.id, Date.now(), 'live');
  }
}

async function without(table: string, run: () => Promise<void>) {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await env.DB.exec(`ALTER TABLE ${table} RENAME TO ${table}_gone`);
  try {
    await run();
  } finally {
    await env.DB.exec(`ALTER TABLE ${table}_gone RENAME TO ${table}`);
  }
}

describe('an invite to a game', () => {
  it.each([
    ['live', JOIN_WAIT_MS],
    ['relaxed', RELAXED_LINK_MS],
  ] as const)('shows a %s invite to the friend only', async (pace, waits) => {
    const { ana, bo, gameId } = await invited(pace);

    expect(await invitesOf(bo)).toEqual([
      { gameId, pace, opponent: 'Ana', askedAt: START, endsAt: START + waits },
    ]);
    expect(await invitesOf(ana)).toEqual([]);
    expect(await openIds(bo)).toEqual([]);
  });

  it('tells the maker who waits the name of the friend who accepts', async () => {
    const { bo, gameId, host } = await invited('relaxed');

    expect((await accept(gameId, bo)).status).toBe(200);

    expect((await nextOf(host, 'state')).seats[1]).toMatchObject({ name: 'Bo' });
  });

  it('does not list an accepted invite whose row could not be removed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { bo, gameId } = await invited('relaxed');
    await env.DB.prepare(
      "CREATE TRIGGER keep_invite BEFORE DELETE ON game_invites BEGIN SELECT RAISE(ABORT, 'no'); END",
    ).run();
    try {
      expect((await accept(gameId, bo)).status).toBe(200);
    } finally {
      await env.DB.prepare('DROP TRIGGER keep_invite').run();
    }

    expect(await inviteRows()).toBe(1);
    expect(await invitesOf(bo)).toEqual([]);
  });

  it('names the invited friend with the open game of the maker', async () => {
    const { ana, gameId } = await invited('relaxed');

    expect((await gamesOf(ana)).open).toMatchObject([{ gameId, waits: 'link', invited: 'Bo' }]);
    expect((await gamesOf(ana)).now).toBe(START);
  });

  it('lets the friend take the seat with the id from the list', async () => {
    const { ana, bo, host } = await invited();
    const gameId = (await invitesOf(bo))[0]!.gameId;

    const guest = await join(gameId, bo);

    expect(await nextOf(guest, 'joined')).toMatchObject({ seat: 1, opponentName: 'Ana' });
    await nextOf(guest, 'state');
    await nextOf(host, 'state');
    expect(await openIds(bo)).toEqual([gameId]);
    expect(await invitesOf(bo)).toEqual([]);
    expect(await inviteRows()).toBe(0);
    expect((await end(gameId, ana)).status).toBe(409);
    expect((await end(gameId, bo)).status).toBe(409);
  });

  it('keeps the seat from a stranger with the address of the game', async () => {
    const { bo, gameId } = await invited();

    const stranger = await join(gameId, await signIn(Date.now(), 'Cy'));

    expect(await nextOf(stranger, 'error')).toMatchObject({ code: 'room-full' });
    expect(await stranger.closed).toBe(1008);
    expect((await readStorage(roomOf(gameId))).room!.seats[1].playerId).toBeNull();
    expect(await invitesOf(bo)).toHaveLength(1);
  });

  it('is only for a friend of the player', async () => {
    const { ana, bo, friendshipId } = await friends();
    const cy = await signIn(Date.now(), 'Cy');

    for (const response of [await create(cy, friendshipId), await create(ana, 'nonsense')]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'not-a-friend' });
    }
    await removeFriend(env.DB, friendshipId, bo.player.id);
    expect((await create(ana, friendshipId)).status).toBe(404);

    expect(await openIds(ana)).toEqual([]);
    expect(await openIds(cy)).toEqual([]);
    expect(await inviteRows()).toBe(0);
  });

  it.each(['ana', 'bo'] as const)('is one per pair, also when %s sends a second', async (who) => {
    const room = await invited();

    const response = await create(room[who], room.friendshipId);

    expect(response.status).toBe(409);
    expect(AlreadyInvited.parse(await response.json()).gameId).toBe(room.gameId);
    expect(await openIds(room.ana)).toEqual([room.gameId]);
    expect(await openIds(room.bo)).toEqual([]);
  });

  it('is one when both invite each other at the same moment', async () => {
    const { ana, bo, friendshipId } = await friends();

    const replies = await Promise.all([create(ana, friendshipId), create(bo, friendshipId)]);

    expect(replies.map((reply) => reply.status).sort()).toEqual([201, 409]);
    expect(await inviteRows()).toBe(1);
    expect([...(await openIds(ana)), ...(await openIds(bo))]).toHaveLength(1);
  });

  it('can be followed by a new one after it ended', async () => {
    const { bo, gameId, friendshipId } = await invited();
    await end(gameId, bo);

    expect((await create(bo, friendshipId)).status).toBe(201);
  });
});

describe('an accepted Anytime invite', () => {
  it('is dealt with nobody connected', async () => {
    const { ana, bo, friendshipId } = await friends();
    const { gameId } = await (
      await create(ana, friendshipId, 'relaxed')
    ).json<{ gameId: string }>();

    for (const response of [await accept(gameId, bo), await accept(gameId, bo)]) {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ gameId });
    }

    const { room, game } = await readStorage(roomOf(gameId));
    expect(room!.seats[1]).toMatchObject({ playerId: bo.player.id, name: 'Bo' });
    expect(game).toBeDefined();
    expect(await inviteRows()).toBe(0);
    expect(await openIds(bo)).toEqual([gameId]);
    await vi.waitFor(async () =>
      expect((await gamesOf(bo)).open[0]).toMatchObject({ opponent: 'Ana', pace: 'relaxed' }),
    );

    const guest = await join(gameId, bo);
    await nextOf(guest, 'joined');
    await nextOf(guest, 'state');
  });

  it('is only for the friend, from the app', async () => {
    const { bo, gameId } = await invited('relaxed');
    const cy = await signIn(Date.now(), 'Cy');

    expect((await accept(gameId, cy)).status).toBe(404);
    expect((await accept(gameId, { cookie: '' })).status).toBe(401);
    expect((await accept(gameId, bo, 'https://evil.test')).status).toBe(403);
    expect((await accept('nonsense', bo)).status).toBe(404);
    expect(await invitesOf(bo)).toHaveLength(1);
  });

  it('is not for a live invite, which needs both players', async () => {
    const { bo, gameId } = await invited();

    expect((await accept(gameId, bo)).status).toBe(404);
    expect(await invitesOf(bo)).toHaveLength(1);
  });

  it('waits while the friend has 5 open games', async () => {
    const { bo, gameId } = await invited('relaxed');
    await fill(bo);

    const response = await accept(gameId, bo);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'too-many-games' });
    expect(await invitesOf(bo)).toHaveLength(1);
  });
});

describe('the end of an invite', () => {
  it('tells the waiting player that the friend declined', async () => {
    const room = await invited();

    expect((await end(room.gameId, room.bo)).status).toBe(204);

    await expectOver(room, 'invite-declined');
    expect((await end(room.gameId, room.bo)).status).toBe(404);
  });

  it('lets the player who asked take it back', async () => {
    const room = await invited();

    expect((await end(room.gameId, room.ana)).status).toBe(204);

    await expectOver(room, 'expired');
  });

  it('lets nobody else end it', async () => {
    const { bo, gameId } = await invited();

    expect((await end(gameId, await signIn(Date.now(), 'Cy'))).status).toBe(404);
    expect(await invitesOf(bo)).toHaveLength(1);
  });

  it.each([
    ['live', JOIN_WAIT_MS],
    ['relaxed', RELAXED_LINK_MS],
  ] as const)('comes when the time of a %s invite is over', async (pace, waits) => {
    const room = await invited(pace);
    expect((await readStorage(roomOf(room.gameId))).alarm).toBe(START + waits);

    setClock(START + waits);
    expect(await invitesOf(room.bo)).toEqual([]);
    expect(await runDurableObjectAlarm(roomOf(room.gameId))).toBe(true);

    await expectOver(room, 'invite-expired');
  });

  it('gives a late friend no seat before the alarm fired', async () => {
    const room = await invited();
    setClock(START + JOIN_WAIT_MS);

    await join(room.gameId, room.bo);

    await expectOver(room, 'invite-expired');
    expect(await openIds(room.bo)).toEqual([]);
  });

  it('seats no friend while the rows of an ended invite cannot be removed', async () => {
    const room = await invited();

    await without('open_games', async () => {
      expect((await end(room.gameId, room.bo)).status).toBe(204);
      expect(await nextOf(room.host, 'error')).toMatchObject({ code: 'invite-declined' });
      const guest = await join(room.gameId, room.bo);
      expect(await nextOf(guest, 'error')).toMatchObject({ code: 'expired' });
    });
    await runDurableObjectAlarm(roomOf(room.gameId));

    expect(await inviteRows()).toBe(0);
    expect((await readStorage(roomOf(room.gameId))).keys).toEqual([]);
  });

  it.each(['asker', 'friend'] as const)('comes when the %s blocks the other', async (blocker) => {
    const played = await dealtRoom();
    const [ana, bo] = played.players;
    played.clients[0]!.send(JSON.stringify({ type: 'resign' }));
    await untilSaved(played.stub);
    const friendshipId = await befriend(ana, bo);
    const { gameId } = await (await create(ana, friendshipId)).json<{ gameId: string }>();
    const host = await join(gameId, ana);
    await nextOf(host, 'joined');

    const by = blocker === 'asker' ? ana : bo;
    expect((await call('POST', '/api/me/blocks', by, { gameId: played.gameId })).status).toBe(204);

    expect(await nextOf(host, 'error')).toMatchObject({
      code: blocker === 'asker' ? 'expired' : 'invite-declined',
    });
    expect(await invitesOf(bo)).toEqual([]);
    expect(await openIds(ana)).toEqual([]);
    expect((await readStorage(roomOf(gameId))).keys).toEqual([]);
  });

  it('keeps a link game that has no invite', async () => {
    const { gameId } = await createRoom();

    expect((await end(gameId, await signIn())).status).toBe(404);
    expect((await readStorage(roomOf(gameId))).room).toBeDefined();
  });
});

describe('a failure half way', () => {
  it.each(['game_invites', 'open_games'])('creates no game without %s', async (table) => {
    const { ana, friendshipId } = await friends();

    await without(table, async () => {
      expect((await create(ana, friendshipId)).status).toBe(503);
    });

    expect(await openIds(ana)).toEqual([]);
    expect(await inviteRows()).toBe(0);
  });

  it('leaves nothing when the room cannot be set up', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ana, friendshipId } = await friends();
    vi.spyOn(env.GAME_ROOM, 'get').mockReturnValue({
      fetch: async () => new Response(null, { status: 500 }),
    } as unknown as ReturnType<typeof env.GAME_ROOM.get>);

    expect((await create(ana, friendshipId)).status).toBe(500);

    expect(await openIds(ana)).toEqual([]);
    expect(await inviteRows()).toBe(0);
  });
});

describe('a deleted account', () => {
  it('ends the game that waits for it', async () => {
    const room = await invited();

    expect((await call('DELETE', '/api/me', room.bo)).status).toBe(204);

    await expectOver(room, 'invite-declined');
  });

  it('keeps the invites while an open game keeps the account', async () => {
    const room = await invited();
    await fill(room.bo);

    expect((await call('DELETE', '/api/me', room.bo)).status).toBe(409);

    expect(await invitesOf(room.bo)).toHaveLength(1);
  });

  it('leaves no invite behind', async () => {
    const { ana, bo, friendshipId } = await friends();
    await create(ana, friendshipId);

    expect(await deletePlayer(env.DB, bo.player.id, Date.now())).toBe(true);

    expect(await inviteRows()).toBe(0);
  });
});
