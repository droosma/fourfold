import { SELF, runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MyGames } from '@fourfold/protocol';

import {
  KEEP_FINISHED_MS,
  JOIN_WAIT_MS,
  RELAXED_REMATCH_TTL_MS,
  REMATCH_RETRY_MS,
  REMATCH_TTL_MS,
} from '../src/clock.js';
import { claimOpenGame, listOpenGames } from '../src/openGames.js';
import { renamePlayer } from '../src/players.js';
import {
  ORIGIN,
  type SignedIn,
  connect,
  dealtRoom,
  nextOf,
  readStorage,
  roomOf,
  setClock,
  signIn,
  untilSaved,
} from './helpers.js';

const START = 1_900_000_000_000;
const rematch = JSON.stringify({ type: 'rematch' });

afterEach(() => vi.restoreAllMocks());

type Dealt = Awaited<ReturnType<typeof dealtRoom>>;
type Client = Dealt['clients'][number];

async function finish(room: Dealt) {
  room.clients[0]!.send(JSON.stringify({ type: 'resign' }));
  for (const client of room.clients) {
    await nextOf(client, 'events');
    await nextOf(client, 'state');
    await nextOf(client, 'gameOver');
  }
  await untilSaved(room.stub);
}

async function finishedRoom() {
  setClock(START);
  const room = await dealtRoom();
  await finish(room);
  return room;
}

const resultsOf = async (clients: Client[]) => {
  const results = [];
  for (const client of clients) {
    results.push(await nextOf(client, 'gameOver'));
  }
  return results;
};

async function rematchesOf({ cookie }: SignedIn) {
  const response = await SELF.fetch(`${ORIGIN}/api/me/games`, { headers: { cookie } });
  return MyGames.parse(await response.json()).rematches;
}

const shown = (player: SignedIn) =>
  vi.waitFor(async () => expect(await rematchesOf(player)).toHaveLength(1));

async function askedRoom() {
  const room = await finishedRoom();
  room.clients[0]!.send(rematch);
  await resultsOf(room.clients);
  await shown(room.players[1]);
  return room;
}

const answer = (method: 'POST' | 'DELETE', gameId: string, { cookie }: SignedIn, origin = ORIGIN) =>
  SELF.fetch(`${ORIGIN}/api/games/${gameId}/rematch`, { method, headers: { cookie, origin } });

const openIds = async ({ player }: SignedIn) =>
  (await listOpenGames(env.DB, player.id, Date.now())).map((game) => game.gameId);

async function relaxedFinishedRoom() {
  setClock(START);
  const host = await signIn(START, 'Ana');
  const other = await signIn(START, 'Bo');
  const response = await SELF.fetch(`${ORIGIN}/api/games`, {
    method: 'POST',
    headers: { cookie: host.cookie, origin: ORIGIN },
    body: JSON.stringify({ pace: 'relaxed' }),
  });
  const { gameId } = await response.json<{ gameId: string }>();
  const clients = [];
  for (const player of [host, other]) {
    const client = await connect(gameId, player);
    client.join();
    await nextOf(client, 'joined');
    clients.push(client);
  }
  for (const client of clients) {
    await nextOf(client, 'state');
  }
  const room = { gameId, stub: roomOf(gameId), players: [host, other] as const, clients };
  room.clients[0]!.send(JSON.stringify({ type: 'resign' }));
  for (const client of clients) {
    await nextOf(client, 'events');
    await nextOf(client, 'state');
    await nextOf(client, 'gameOver');
  }
  await untilSaved(room.stub);
  return room;
}

describe('two votes', () => {
  it('open exactly one new game with both players, also at the same moment', async () => {
    const room = await finishedRoom();
    const [host, guest] = room.players;

    for (const client of room.clients) {
      client.send(rematch);
    }

    let gameId: string | null = null;
    for (const client of room.clients) {
      await nextOf(client, 'gameOver');
      const second = await nextOf(client, 'gameOver');
      expect(second.rematchVotes).toEqual([true, true]);
      gameId = second.rematchGameId;
    }
    expect(await openIds(host)).toEqual([gameId]);
    expect(await openIds(guest)).toEqual([gameId]);
    expect(await rematchesOf(guest)).toEqual([]);
    room.clients[0]!.send(rematch);
    expect((await nextOf(room.clients[0]!, 'gameOver')).rematchGameId).toBe(gameId);
    for (const player of room.players) {
      expect(await (await answer('POST', room.gameId, player)).json()).toEqual({ gameId });
    }
  });

  it.each([0, 1] as const)('lets the other start when seat %i started', async (starter) => {
    const random = crypto.getRandomValues.bind(crypto);
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      const bytes = array as Uint8Array;
      if (bytes.length === 1) {
        bytes.fill(starter);
      } else {
        random(bytes);
      }
      return array;
    });
    const room = await askedRoom();
    expect((await readStorage(room.stub)).game!.state.starter).toBe(starter);

    const { gameId } = await (
      await answer('POST', room.gameId, room.players[1])
    ).json<{ gameId: string }>();

    const clients = [];
    for (const player of room.players) {
      const client = await connect(gameId, player);
      client.join();
      await nextOf(client, 'joined');
      clients.push(client);
    }
    for (const client of clients) {
      expect((await nextOf(client, 'state')).view.current).toBe(starter === 0 ? 1 : 0);
    }
  });

  it('deals an Anytime rematch at once, with nobody there', async () => {
    const room = await relaxedFinishedRoom();
    room.clients[0]!.send(rematch);
    await resultsOf(room.clients);
    await shown(room.players[1]);
    for (const client of room.clients) {
      client.close();
    }

    const response = await answer('POST', room.gameId, room.players[1]);

    const { gameId } = await response.json<{ gameId: string }>();
    const { room: next, game } = await readStorage(roomOf(gameId));
    expect(next!.pace).toBe('relaxed');
    expect(game!.state.starter).not.toBe((await readStorage(room.stub)).game!.state.starter);
    const [open] = await listOpenGames(env.DB, room.players[0].player.id, START);
    expect(open).toMatchObject({ gameId, pace: 'relaxed', endsAt: game!.deadline });
  });

  it('do not count the finished game against the limit while its row is there', async () => {
    const room = await askedRoom();
    const guest = room.players[1];
    for (const id of [room.gameId, 'a', 'b', 'c', 'd']) {
      await claimOpenGame(env.DB, id, guest.player.id, START, 'live');
    }

    expect((await answer('POST', room.gameId, guest)).status).toBe(200);
  });
});

describe('a new game', () => {
  it('takes the names that the players have now', async () => {
    const room = await askedRoom();
    await renamePlayer(env.DB, room.players[0].player.id, 'Cleo');

    const response = await answer('POST', room.gameId, room.players[1]);

    const { gameId } = await response.json<{ gameId: string }>();
    const { room: next } = await readStorage(roomOf(gameId));
    expect(next!.seats.map((seat) => seat.name)).toEqual(['Cleo', 'Bo']);
  });
});

describe('a rematch request', () => {
  it('shows only to the player who is asked, also after they left', async () => {
    const room = await askedRoom();
    const [host, guest] = room.players;
    room.clients[1]!.close();

    expect(await rematchesOf(guest)).toEqual([
      {
        gameId: room.gameId,
        pace: 'live',
        opponent: 'Ana',
        askedAt: START,
        endsAt: START + REMATCH_TTL_MS,
      },
    ]);
    expect(await rematchesOf(host)).toEqual([]);
    expect(await rematchesOf(await signIn())).toEqual([]);
  });

  it('is refused when declined, and can be asked again', async () => {
    const room = await askedRoom();
    const guest = room.players[1];

    expect((await answer('DELETE', room.gameId, guest)).status).toBe(204);

    for (const result of await resultsOf(room.clients)) {
      expect(result).toMatchObject({
        rematchVotes: [false, false],
        rematchRefused: { reason: 'declined', seat: 1 },
      });
    }
    expect(await rematchesOf(guest)).toEqual([]);
    expect((await answer('POST', room.gameId, guest)).status).toBe(404);
    room.clients[0]!.send(rematch);
    await resultsOf(room.clients);
    await shown(guest);
  });

  it('is refused at the limit of open games', async () => {
    const room = await askedRoom();
    const guest = room.players[1];
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      await claimOpenGame(env.DB, id, guest.player.id, START, 'live');
    }

    const response = await answer('POST', room.gameId, guest);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'too-many-games', player: 'you' });
    for (const result of await resultsOf(room.clients)) {
      expect(result.rematchRefused).toEqual({ reason: 'too-many-games', seat: 1 });
    }
    expect(await openIds(room.players[0])).toEqual([]);
    expect(await rematchesOf(guest)).toEqual([]);
  });

  it('is refused when the other account is deleted', async () => {
    const room = await finishedRoom();
    const gone = room.players[1];
    const deleted = await SELF.fetch(`${ORIGIN}/api/me`, {
      method: 'DELETE',
      headers: { cookie: gone.cookie, origin: ORIGIN },
    });
    expect(deleted.status).toBe(204);

    room.clients[0]!.send(rematch);

    expect(await nextOf(room.clients[0]!, 'gameOver')).toMatchObject({
      rematchVotes: [false, false],
      rematchRefused: { reason: 'player-gone', seat: 1 },
    });
  });

  it('opens no game when the player who asked deleted the account', async () => {
    const room = await askedRoom();
    const [host, guest] = room.players;
    const deleted = await SELF.fetch(`${ORIGIN}/api/me`, {
      method: 'DELETE',
      headers: { cookie: host.cookie, origin: ORIGIN },
    });
    expect(deleted.status).toBe(204);

    const response = await answer('POST', room.gameId, guest);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'player-gone', player: 'opponent' });
    expect(await openIds(guest)).toEqual([]);
  });

  it.each([0, 1] as const)('goes away when the account of seat %i is deleted', async (seat) => {
    const room = await askedRoom();

    const response = await SELF.fetch(`${ORIGIN}/api/me`, {
      method: 'DELETE',
      headers: { cookie: room.players[seat].cookie, origin: ORIGIN },
    });

    expect(response.status).toBe(204);
    const { results } = await env.DB.prepare('SELECT * FROM rematch_invites WHERE game_id = ?')
      .bind(room.gameId)
      .all();
    expect(results).toEqual([]);
  });

  it('takes no answer from the asker, a third player or another origin', async () => {
    const room = await askedRoom();
    const [host, guest] = room.players;
    const third = await signIn();

    for (const method of ['POST', 'DELETE'] as const) {
      expect((await answer(method, room.gameId, host)).status).toBe(404);
      expect((await answer(method, room.gameId, third)).status).toBe(404);
      expect((await answer(method, room.gameId, guest, 'https://evil.test')).status).toBe(403);
      expect((await answer(method, 'nonsense', guest)).status).toBe(404);
    }
    expect((await readStorage(room.stub)).room!.rematch!.votes).toEqual([true, false]);
  });

  it('is refused while the game runs', async () => {
    const room = await dealtRoom();

    room.clients[0]!.send(rematch);

    expect(await nextOf(room.clients[0]!, 'error')).toMatchObject({ code: 'wrong-step' });
  });
});

describe('the end of a request', () => {
  it('comes after 10 minutes in a live game', async () => {
    const room = await askedRoom();
    expect((await readStorage(room.stub)).alarm).toBe(START + REMATCH_TTL_MS);

    setClock(START + REMATCH_TTL_MS);
    expect(await rematchesOf(room.players[1])).toEqual([]);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    for (const result of await resultsOf(room.clients)) {
      expect(result.rematchVotes).toEqual([false, false]);
    }
    expect((await readStorage(room.stub)).alarm).toBe(START + KEEP_FINISHED_MS);
    expect((await answer('POST', room.gameId, room.players[1])).status).toBe(404);
  });

  it('opens no game for a late answer before the alarm fired', async () => {
    const room = await askedRoom();
    setClock(START + REMATCH_TTL_MS);

    expect((await answer('POST', room.gameId, room.players[1])).status).toBe(404);

    await resultsOf(room.clients);
    expect(await openIds(room.players[0])).toEqual([]);
  });

  it('comes after 7 days in an Anytime game, and the room waits for it', async () => {
    const room = await relaxedFinishedRoom();
    room.clients[0]!.send(rematch);
    await resultsOf(room.clients);
    await shown(room.players[1]);
    expect((await rematchesOf(room.players[1]))[0]!.endsAt).toBe(START + RELAXED_REMATCH_TTL_MS);

    setClock(START + KEEP_FINISHED_MS);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);
    expect((await readStorage(room.stub)).alarm).toBe(START + RELAXED_REMATCH_TTL_MS);

    setClock(START + RELAXED_REMATCH_TTL_MS);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);
    expect(await readStorage(room.stub)).toMatchObject({ keys: [], alarm: null });
  });

  it('lets both ask again when nobody came to the new game', async () => {
    const room = await askedRoom();
    const { gameId } = await (
      await answer('POST', room.gameId, room.players[1])
    ).json<{ gameId: string }>();
    await resultsOf(room.clients);
    setClock(START + JOIN_WAIT_MS);
    await runDurableObjectAlarm(roomOf(gameId));
    await vi.waitFor(async () => expect((await readStorage(roomOf(gameId))).keys).toEqual([]));

    room.clients[0]!.send(rematch);

    for (const result of await resultsOf(room.clients)) {
      expect(result).toMatchObject({ rematchVotes: [true, false], rematchGameId: null });
    }
  });
});

async function rejoin(gameId: string, player: SignedIn) {
  const client = await connect(gameId, player);
  client.join();
  await nextOf(client, 'joined');
  await nextOf(client, 'state');
  return client;
}

describe('a join of the finished game', () => {
  it('forgets the request when the new game is gone', async () => {
    const room = await askedRoom();
    const { gameId } = await (
      await answer('POST', room.gameId, room.players[1])
    ).json<{ gameId: string }>();
    await resultsOf(room.clients);
    setClock(START + JOIN_WAIT_MS);
    await runDurableObjectAlarm(roomOf(gameId));
    await vi.waitFor(async () => expect((await readStorage(roomOf(gameId))).keys).toEqual([]));

    const host = await rejoin(room.gameId, room.players[0]);

    for (const result of await resultsOf([host, room.clients[1]!])) {
      expect(result).toMatchObject({ rematchVotes: [false, false], rematchGameId: null });
    }
    await host.ping();
    expect(host.frames.filter((frame) => frame.includes('"gameOver"'))).toHaveLength(1);
  });

  it('opens the agreed rematch when nobody was there at the retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = await relaxedFinishedRoom();
    room.clients[0]!.send(rematch);
    await resultsOf(room.clients);
    await shown(room.players[1]);
    for (const client of room.clients) {
      client.close();
    }
    await vi.waitFor(async () => {
      const { seats } = (await readStorage(room.stub)).room!;
      expect(seats.map((seat) => seat.connected)).toEqual([false, false]);
    });
    await env.DB.exec('ALTER TABLE open_games RENAME TO open_games_gone');
    try {
      expect((await answer('POST', room.gameId, room.players[1])).status).toBe(503);
    } finally {
      await env.DB.exec('ALTER TABLE open_games_gone RENAME TO open_games');
    }
    setClock(START + REMATCH_RETRY_MS);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);
    expect(await openIds(room.players[0])).toEqual([]);

    const host = await rejoin(room.gameId, room.players[0]);

    expect(await nextOf(host, 'gameOver')).toMatchObject({ rematchGameId: null });
    const { rematchGameId } = await nextOf(host, 'gameOver');
    expect(await openIds(room.players[0])).toEqual([rematchGameId]);
  });
});

describe('a database that fails', () => {
  it('answers 503 and opens the agreed rematch at the next try', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = await askedRoom();
    await env.DB.exec('ALTER TABLE open_games RENAME TO open_games_gone');
    try {
      expect((await answer('POST', room.gameId, room.players[1])).status).toBe(503);
    } finally {
      await env.DB.exec('ALTER TABLE open_games_gone RENAME TO open_games');
    }
    for (const result of await resultsOf(room.clients)) {
      expect(result).toMatchObject({ rematchVotes: [true, true], rematchGameId: null });
    }

    setClock(START + REMATCH_RETRY_MS);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    const [result] = await resultsOf(room.clients);
    expect(await openIds(room.players[0])).toEqual([result!.rematchGameId]);
  });

  async function failForTheGuest(room: Dealt) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const guest = room.players[1].player.id;
    await env.DB.prepare(
      `CREATE TRIGGER no_claim BEFORE INSERT ON open_games WHEN NEW.player_id = '${guest}'
       BEGIN SELECT RAISE(ABORT, 'no'); END`,
    ).run();
    await env.DB.prepare(
      "CREATE TRIGGER no_removal BEFORE DELETE ON open_games BEGIN SELECT RAISE(ABORT, 'no'); END",
    ).run();
    try {
      expect((await answer('POST', room.gameId, room.players[1])).status).toBe(503);
    } finally {
      await env.DB.prepare('DROP TRIGGER no_claim').run();
      await env.DB.prepare('DROP TRIGGER no_removal').run();
    }
    await resultsOf(room.clients);
    expect(await openIds(room.players[0])).toHaveLength(1);
  }

  it('uses the id of a failed attempt again, so that no row stays behind', async () => {
    const room = await askedRoom();
    await failForTheGuest(room);

    setClock(START + REMATCH_RETRY_MS);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    const [result] = await resultsOf(room.clients);
    expect(await openIds(room.players[0])).toEqual([result!.rematchGameId]);
  });

  it('removes the row of a failed attempt when the request ends', async () => {
    const room = await askedRoom();
    await failForTheGuest(room);

    setClock(START + REMATCH_TTL_MS);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    await resultsOf(room.clients);
    expect(await openIds(room.players[0])).toEqual([]);
  });

  it.each(['declines', 'lets the time pass'] as const)(
    'removes the row of a failed attempt after the database failed when the player %s',
    async (how) => {
      const room = await askedRoom();
      await failForTheGuest(room);
      await env.DB.prepare(
        "CREATE TRIGGER no_removal BEFORE DELETE ON open_games BEGIN SELECT RAISE(ABORT, 'no'); END",
      ).run();
      const end = how === 'declines' ? START : START + REMATCH_TTL_MS;
      try {
        setClock(end);
        if (how === 'declines') {
          expect((await answer('DELETE', room.gameId, room.players[1])).status).toBe(204);
        } else {
          expect(await runDurableObjectAlarm(room.stub)).toBe(true);
        }
        await resultsOf(room.clients);
        expect(await openIds(room.players[0])).toHaveLength(1);
      } finally {
        await env.DB.prepare('DROP TRIGGER no_removal').run();
      }
      expect((await readStorage(room.stub)).room!.staleClaims!.ids).toHaveLength(1);

      setClock(end + 5_000);
      expect(await runDurableObjectAlarm(room.stub)).toBe(true);

      expect(await openIds(room.players[0])).toEqual([]);
      expect((await readStorage(room.stub)).room!.staleClaims).toBeUndefined();
    },
  );

  it('does not stop two votes when the request cannot be stored', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = await finishedRoom();
    await env.DB.exec('ALTER TABLE rematch_invites RENAME TO rematch_invites_gone');
    try {
      room.clients[0]!.send(rematch);
      await resultsOf(room.clients);
      room.clients[1]!.send(rematch);
      for (const result of await resultsOf(room.clients)) {
        expect(result.rematchGameId).not.toBeNull();
      }
    } finally {
      await env.DB.exec('ALTER TABLE rematch_invites_gone RENAME TO rematch_invites');
    }
  });
});
