import { chooseAction, viewFor } from '@fourfold/engine';
import type { PlayerIndex } from '@fourfold/engine';
import { MyGames } from '@fourfold/protocol';
import { SELF, runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RELAXED_IDLE_GAME_MS, RELAXED_LINK_MS, RELAXED_TURN_MS } from '../src/clock.js';
import { MAX_OPEN_GAMES, claimOpenGame, listOpenGames } from '../src/openGames.js';
import { deletePlayer } from '../src/players.js';
import {
  ORIGIN,
  type SignedIn,
  connect,
  nextOf,
  readStorage,
  roomOf,
  seatVersionIsOld,
  setClock,
  signIn,
} from './helpers.js';

const START = 1_900_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

let now = START;
const advance = (ms: number) => setClock((now += ms));

beforeEach(() => setClock((now = START)));

const post = ({ cookie }: SignedIn, body: string) =>
  SELF.fetch(`${ORIGIN}/api/games`, {
    method: 'POST',
    headers: { cookie, origin: ORIGIN },
    body,
  });

async function gamesOf({ cookie }: SignedIn) {
  const response = await SELF.fetch(`${ORIGIN}/api/me/games`, { headers: { cookie } });
  return MyGames.parse(await response.json()).open;
}

async function linked() {
  const [ana, bo] = [await signIn(now, 'Ana'), await signIn(now, 'Bo')];
  const response = await post(ana, JSON.stringify({ pace: 'relaxed' }));
  expect(response.status).toBe(201);
  const { gameId } = await response.json<{ gameId: string }>();
  return { players: [ana, bo] as const, gameId, stub: roomOf(gameId) };
}

type Game = Awaited<ReturnType<typeof linked>>;

async function sit(game: Game, player: SignedIn) {
  const client = await connect(game.gameId, player);
  client.join();
  const joined = await nextOf(client, 'joined');
  return { ...client, joined };
}

async function leave(game: Game, client: Awaited<ReturnType<typeof sit>>) {
  client.close();
  await vi.waitFor(async () => {
    const { room } = await readStorage(game.stub);
    expect(room!.seats[client.joined.seat].connected).toBe(false);
  });
}

async function visit(game: Game, player: SignedIn) {
  await leave(game, await sit(game, player));
}

async function dealt() {
  const game = await linked();
  await visit(game, game.players[0]);
  const guest = await sit(game, game.players[1]);
  await nextOf(guest, 'state');
  await leave(game, guest);
  return game;
}

const stored = async (game: Game) => (await readStorage(game.stub)).game!;

async function takeTurn(game: Game) {
  const { state } = await stored(game);
  const seat = state.current;
  const client = await sit(game, game.players[seat]);
  await nextOf(client, 'state');
  for (let current = state; current.turn === state.turn; current = (await stored(game)).state) {
    const action = chooseAction(viewFor(current, seat), 'normal', 'async');
    client.send(JSON.stringify({ type: 'act', action }));
    await nextOf(client, 'events');
    await nextOf(client, 'state');
  }
  await leave(game, client);
}

async function expectListed(game: Game) {
  const { state, deadline } = await stored(game);
  await vi.waitFor(async () => {
    for (const [seat, player] of game.players.entries()) {
      expect(await gamesOf(player)).toMatchObject([
        { pace: 'relaxed', yourTurn: seat === state.current, endsAt: deadline },
      ]);
    }
  });
}

const openIds = async ({ player }: SignedIn) =>
  (await listOpenGames(env.DB, player.id, now)).map(({ gameId }) => gameId);

describe('POST /api/games with a pace', () => {
  it.each(['{"pace":"slow"}', '{"speed":"live"}', '{oops'])('refuses %s', async (body) => {
    const ana = await signIn(now);

    expect((await post(ana, body)).status).toBe(400);
    expect(await gamesOf(ana)).toEqual([]);
  });

  it('makes a live game without one', async () => {
    const ana = await signIn(now);

    expect((await post(ana, '{}')).status).toBe(201);
    expect(await gamesOf(ana)).toMatchObject([{ pace: 'live', endsAt: null }]);
  });
});

describe('a relaxed link', () => {
  it('waits 7 days, also after its maker left', async () => {
    const game = await linked();
    const ana = await sit(game, game.players[0]);
    expect(ana.joined).toMatchObject({ pace: 'relaxed', linkMsLeft: RELAXED_LINK_MS });
    await leave(game, ana);

    expect((await readStorage(game.stub)).alarm).toBe(START + RELAXED_LINK_MS);
    expect(await gamesOf(game.players[0])).toMatchObject([
      { pace: 'relaxed', waits: 'link', yourTurn: false, endsAt: START + RELAXED_LINK_MS },
    ]);
  });

  it('deals when the other one joins after 6 days, with the maker away', async () => {
    const game = await linked();
    advance(6 * DAY);

    const bo = await sit(game, game.players[1]);

    expect(bo.joined).toMatchObject({ seat: 1, pace: 'relaxed', opponentName: 'Ana' });
    expect((await nextOf(bo, 'state')).deadline).toBe(now + RELAXED_TURN_MS);
    await expectListed(game);
  });

  it('is over after 8 days, also when the alarm is late', async () => {
    const game = await linked();
    advance(8 * DAY);

    const client = await connect(game.gameId, game.players[1]);
    client.join();

    expect(await nextOf(client, 'error')).toMatchObject({ code: 'expired' });
    expect(await openIds(game.players[0])).toEqual([]);
    expect(await readStorage(game.stub)).toMatchObject({ keys: [], alarm: null });
  });
});

describe('a relaxed game', () => {
  it('is played for ten turns with one player connected at a time', async () => {
    const game = await dealt();
    const first = (await stored(game)).state.turn;

    for (let turns = 0; turns < 10; turns++) {
      advance(2 * DAY);
      await takeTurn(game);
      await expectListed(game);
    }

    const { state } = await stored(game);
    expect(state.turn).toBe(first + 10);
    expect(state.result).toBeNull();
  }, 30_000);

  it('lets the other player claim it after 3 days, not before', async () => {
    const game = await dealt();
    const { state } = await stored(game);
    const waiting: PlayerIndex = state.current === 0 ? 1 : 0;
    advance(RELAXED_TURN_MS - 1);
    const client = await sit(game, game.players[waiting]);
    await nextOf(client, 'state');
    client.send(JSON.stringify({ type: 'claimTimeout' }));
    expect(await nextOf(client, 'error')).toMatchObject({ code: 'claim-too-early' });

    advance(1);
    client.send(JSON.stringify({ type: 'claimTimeout' }));

    await nextOf(client, 'events');
    await nextOf(client, 'state');
    expect(await nextOf(client, 'gameOver')).toMatchObject({
      result: { winners: [waiting], reason: 'timeout' },
    });
  });

  it('is emptied after 14 days without a move, not before', async () => {
    const game = await dealt();
    await expectListed(game);
    advance(RELAXED_IDLE_GAME_MS - 1);
    expect(await openIds(game.players[1])).toEqual([game.gameId]);
    await runDurableObjectAlarm(game.stub);
    expect((await readStorage(game.stub)).game).toBeDefined();

    advance(1);
    await runDurableObjectAlarm(game.stub);

    expect(await readStorage(game.stub)).toMatchObject({ keys: [], alarm: null });
    for (const player of game.players) expect(await openIds(player)).toEqual([]);
  });

  it('counts toward the limit and keeps the account after 10 days without a move', async () => {
    const ana = await signIn(now);
    const { id } = ana.player;
    for (let place = 0; place < MAX_OPEN_GAMES; place++) {
      await claimOpenGame(env.DB, `old-${place}`, id, now, 'relaxed');
    }
    advance(10 * DAY);

    expect(await claimOpenGame(env.DB, 'sixth', id, now, 'live')).toBe(false);
    expect(await deletePlayer(env.DB, id, now)).toBe(false);
  });

  it('keeps the time of the turn after a deploy closes a socket', async () => {
    const game = await dealt();
    const { state, deadline } = await stored(game);
    const client = await sit(game, game.players[state.current]);
    await seatVersionIsOld(game.stub, state.current);
    advance(DAY);

    await leave(game, client);

    expect((await stored(game)).deadline).toBe(deadline);
  });
});
