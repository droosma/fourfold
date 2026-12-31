import { SELF, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';

import { MyGames } from '@fourfold/protocol';

import {
  IDLE_GAME_MS,
  JOIN_WAIT_MS,
  LIVE_TURN_MS,
  MAX_REMOVALS,
  rowRetryDelay,
} from '../src/clock.js';
import { MAX_OPEN_GAMES, RENEW_AFTER_MS, claimOpenGame, listOpenGames } from '../src/openGames.js';
import { deletePlayer } from '../src/players.js';
import { getGame, getRoom, putGame, putRoom } from '../src/storage.js';
import {
  ORIGIN,
  type SignedIn,
  connect,
  createRoom,
  dealtRoom,
  nextOf,
  postGame,
  readStorage,
  roomOf,
  seatVersionIsOld,
  setClock,
  signIn,
} from './helpers.js';

const START = 1_900_000_000_000;

const getGames = (cookie: string) => SELF.fetch(`${ORIGIN}/api/me/games`, { headers: { cookie } });

async function openOf({ cookie }: SignedIn) {
  const response = await getGames(cookie);
  expect(response.status).toBe(200);
  return MyGames.parse(await response.json()).open;
}

const post = ({ cookie }: SignedIn) => postGame({ cookie, origin: ORIGIN });

async function createMany(player: SignedIn, count: number) {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const response = await post(player);
    expect(response.status).toBe(201);
    ids.push((await response.json<{ gameId: string }>()).gameId);
  }
  return ids;
}

async function join(gameId: string, player: SignedIn) {
  const client = await connect(gameId, player);
  client.join();
  return client;
}

const deleteAccount = ({ cookie }: SignedIn) =>
  SELF.fetch(`${ORIGIN}/api/me`, { method: 'DELETE', headers: { cookie, origin: ORIGIN } });

const breakOpenGames = () => env.DB.exec('ALTER TABLE open_games RENAME TO open_games_gone');
const repairOpenGames = () => env.DB.exec('ALTER TABLE open_games_gone RENAME TO open_games');

type Dealt = Awaited<ReturnType<typeof dealtRoom>>;

async function takeTurn({ clients, states }: Dealt) {
  const seat = states[0].view.current;
  const other = seat === 0 ? 1 : 0;
  for (let draw = 0; draw < 2; draw++) {
    clients[seat]!.send(JSON.stringify({ type: 'act', action: { type: 'draw', source: 'pile' } }));
    for (const client of clients) {
      await nextOf(client, 'events');
      await nextOf(client, 'state');
    }
  }
  return { seat, other } as const;
}

describe('GET /api/me/games', () => {
  it('lists a new game for its maker only, as a link that waits', async () => {
    setClock(START);
    const { gameId, host } = await createRoom();
    const response = await getGames(host.cookie);

    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      now: START,
      finished: [],
      rematches: [],
      invites: [],
      searches: [],
      open: [
        {
          gameId,
          pace: 'live',
          openedAt: START,
          opponent: null,
          yourTurn: false,
          endsAt: null,
          waits: 'link',
        },
      ],
    });
    expect(await openOf(await signIn())).toEqual([]);
  });

  it('lists a joined game for both, with the turn and its end', async () => {
    setClock(START);
    const room = await dealtRoom();
    const current = room.states[0].view.current;

    for (const [seat, player] of room.players.entries()) {
      await vi.waitFor(async () =>
        expect(await openOf(player)).toEqual([
          {
            gameId: room.gameId,
            pace: 'live',
            openedAt: START,
            opponent: seat === 0 ? 'Bo' : 'Ana',
            yourTurn: seat === current,
            endsAt: START + LIVE_TURN_MS,
          },
        ]),
      );
    }
  });

  it('follows the turn', async () => {
    setClock(START);
    const room = await dealtRoom();
    setClock(START + 5_000);

    const { seat, other } = await takeTurn(room);

    await vi.waitFor(async () => {
      expect(await openOf(room.players[other]!)).toMatchObject([
        { yourTurn: true, endsAt: START + 5_000 + LIVE_TURN_MS },
      ]);
      expect(await openOf(room.players[seat]!)).toMatchObject([{ yourTurn: false }]);
    });
  });

  it('follows the new end of the turn when a deploy closes a socket', async () => {
    setClock(START);
    const room = await dealtRoom();
    await seatVersionIsOld(room.stub, 1);
    setClock(START + 50_000);

    room.clients[1]!.close();

    await vi.waitFor(async () =>
      expect(await openOf(room.players[0])).toMatchObject([
        { endsAt: START + 50_000 + LIVE_TURN_MS },
      ]),
    );
  });

  it('lists no game after the end', async () => {
    const room = await dealtRoom();

    room.clients[1]!.send(JSON.stringify({ type: 'resign' }));

    for (const player of room.players) {
      await vi.waitFor(async () => expect(await openOf(player)).toEqual([]));
    }
  });

  it('lists no game after the room expired before the deal', async () => {
    setClock(START);
    const { host, stub } = await createRoom();

    setClock(START + JOIN_WAIT_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect(await openOf(host)).toEqual([]);
  });

  it('lists no game after a game expired without moves', async () => {
    setClock(START);
    const room = await dealtRoom();

    setClock(START + IDLE_GAME_MS);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    for (const player of room.players) expect(await openOf(player)).toEqual([]);
  });

  it('answers 401 to a signed-out caller', async () => {
    expect((await getGames('')).status).toBe(401);
  });
});

describe('the limit of open games', () => {
  it('refuses a sixth game', async () => {
    const ana = await signIn();
    await createMany(ana, MAX_OPEN_GAMES);

    const sixth = await post(ana);

    expect(sixth.status).toBe(409);
    expect(await sixth.json()).toEqual({ error: 'too-many-games' });
  });

  it('refuses a seat in a sixth game, and lets a seated player back in', async () => {
    const ana = await signIn();
    const [own] = await createMany(ana, MAX_OPEN_GAMES);
    const other = await createRoom('Bo');

    const refused = await join(other.gameId, ana);

    expect(await refused.next()).toMatchObject({ type: 'error', code: 'too-many-games' });
    expect(await refused.closed).toBe(1008);
    expect((await readStorage(other.stub)).room!.seats[1].playerId).toBeNull();
    const again = await join(own!, ana);
    expect(await nextOf(again, 'joined')).toMatchObject({ seat: 0 });
  });

  it('creates one of ten games requested at once with 4 open games', async () => {
    const ana = await signIn();
    await createMany(ana, MAX_OPEN_GAMES - 1);

    const responses = await Promise.all(Array.from({ length: 10 }, () => post(ana)));

    const statuses = responses.map((response) => response.status).sort();
    expect(statuses).toEqual([201, ...Array<number>(9).fill(409)]);
    expect(await openOf(ana)).toHaveLength(MAX_OPEN_GAMES);
  });

  it('does not count a row of 25 hours ago', async () => {
    const ana = await signIn();
    await createMany(ana, MAX_OPEN_GAMES - 1);
    const old = Date.now() - 25 * RENEW_AFTER_MS - 1;
    await claimOpenGame(env.DB, 'old', ana.player.id, old, 'live');

    await createMany(ana, 1);

    const open = await listOpenGames(env.DB, ana.player.id, Date.now());
    expect(open.map(({ gameId }) => gameId)).not.toContain('old');
  });
});

describe('DELETE /api/me with an open game', () => {
  it('answers 409 and keeps the account', async () => {
    const { host } = await createRoom();

    const response = await deleteAccount(host);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'open-games' });
    expect(await openOf(host)).toHaveLength(1);
  });

  it('deletes nothing when a game opened after an earlier check', async () => {
    const ana = await signIn();
    await createMany(ana, 1);

    expect(await deletePlayer(env.DB, ana.player.id, Date.now())).toBe(false);

    expect(await openOf(ana)).toHaveLength(1);
  });
});

describe('when D1 fails', () => {
  it('creates no game', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const ana = await signIn();
    await breakOpenGames();
    try {
      const response = await post(ana);

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: 'unavailable' });
    } finally {
      await repairOpenGames();
    }
  });

  it('gives no seat, and seats the player on the next try', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { gameId } = await createRoom();
    const bo = await signIn(Date.now(), 'Bo');
    const connected = await connect(gameId, bo);
    await breakOpenGames();
    try {
      connected.join();

      expect(await connected.next()).toMatchObject({ type: 'error', code: 'unavailable' });
      expect(await connected.closed).toBe(1011);
    } finally {
      await repairOpenGames();
    }
    const again = await join(gameId, bo);
    expect(await nextOf(again, 'joined')).toMatchObject({ seat: 1 });
  });

  it('removes the row of an expired room later, and seats nobody meanwhile', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setClock(START);
    const { gameId, host, stub } = await createRoom();
    setClock(START + JOIN_WAIT_MS);
    await breakOpenGames();
    try {
      expect(await runDurableObjectAlarm(stub)).toBe(true);
      const late = await join(gameId, host);
      expect(await late.next()).toMatchObject({ type: 'error', code: 'expired' });
      expect(await late.closed).toBe(1008);
    } finally {
      await repairOpenGames();
    }
    const retryAt = START + JOIN_WAIT_MS + rowRetryDelay(1);
    expect((await readStorage(stub)).alarm).toBe(retryAt);

    setClock(retryAt);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect(await openOf(host)).toEqual([]);
    expect(await readStorage(stub)).toMatchObject({ keys: [], alarm: null });
  });

  it('gives up on the row of an expired room after the last try', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setClock(START);
    const { stub } = await createRoom();
    await runInDurableObject(stub, async (_room, { storage }) => {
      const room = (await getRoom(storage))!;
      await putRoom(storage, { ...room, removalFailures: MAX_REMOVALS - 1 });
    });
    setClock(START + JOIN_WAIT_MS);
    await breakOpenGames();
    try {
      expect(await runDurableObjectAlarm(stub)).toBe(true);
    } finally {
      await repairOpenGames();
    }

    expect(await readStorage(stub)).toMatchObject({ keys: [], alarm: null });
  });

  it('goes on with the game and writes the rows later', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setClock(START);
    const room = await dealtRoom();
    await vi.waitFor(async () =>
      expect(await openOf(room.players[0])).toMatchObject([{ endsAt: START + LIVE_TURN_MS }]),
    );
    setClock(START + 5_000);
    await breakOpenGames();
    let turn: Awaited<ReturnType<typeof takeTurn>>;
    try {
      turn = await takeTurn(room);
      await vi.waitFor(async () =>
        expect((await readStorage(room.stub)).game!.rowDue).toBeDefined(),
      );
    } finally {
      await repairOpenGames();
    }
    const { game, alarm } = await readStorage(room.stub);
    expect(alarm).toBe(game!.rowDue!.at);

    setClock(game!.rowDue!.at);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    expect(await openOf(room.players[turn.other]!)).toMatchObject([
      { yourTurn: true, endsAt: START + 5_000 + LIVE_TURN_MS },
    ]);
    const after = await readStorage(room.stub);
    expect(after.game!.rowDue).toBeUndefined();
    expect(after.alarm).toBe(START + 5_000 + IDLE_GAME_MS);
  });

  it('removes the rows of a finished game later', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = await dealtRoom();
    await breakOpenGames();
    try {
      room.clients[1]!.send(JSON.stringify({ type: 'resign' }));
      await vi.waitFor(async () =>
        expect((await readStorage(room.stub)).game!.rowDue).toBeDefined(),
      );
    } finally {
      await repairOpenGames();
    }
    const { game } = await readStorage(room.stub);

    setClock(game!.rowDue!.at);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    for (const player of room.players) expect(await openOf(player)).toEqual([]);
  });
});

describe('a move that does not change the turn', () => {
  it('renews the rows once an hour has passed', async () => {
    setClock(START);
    const room = await dealtRoom();
    const seat = room.states[0].view.current;
    await runInDurableObject(roomOf(room.gameId), async (_room, { storage }) => {
      const game = (await getGame(storage))!;
      await putGame(storage, { ...game, deadline: START + 2 * RENEW_AFTER_MS });
    });
    setClock(START + RENEW_AFTER_MS);

    room.clients[seat]!.send(
      JSON.stringify({ type: 'act', action: { type: 'draw', source: 'pile' } }),
    );

    await vi.waitFor(async () => {
      const row = await env.DB.prepare('SELECT moved_at FROM open_games WHERE game_id = ?')
        .bind(room.gameId)
        .first<{ moved_at: number }>();
      expect(row!.moved_at).toBe(START + RENEW_AFTER_MS);
    });
  });
});
