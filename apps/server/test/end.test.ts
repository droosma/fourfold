import { chooseAction } from '@fourfold/engine';
import type { PlayerIndex } from '@fourfold/engine';
import { runDurableObjectAlarm } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

import { KEEP_FINISHED_MS } from '../src/clock.js';
import {
  connect,
  createRoom,
  dealtRoom,
  nextOf,
  readStorage,
  setClock,
  untilSaved,
} from './helpers.js';

const START = 1_900_000_000_000;
const SEATS = [0, 1] as const;

type Dealt = Awaited<ReturnType<typeof dealtRoom>>;
type Client = Dealt['clients'][number];

const act = (client: Client, action: object) =>
  client.send(JSON.stringify({ type: 'act', action }));

const resign = (client: Client) => client.send(JSON.stringify({ type: 'resign' }));

async function changeSeenBy(client: Client) {
  const { events } = await nextOf(client, 'events');
  const state = await nextOf(client, 'state');
  return { events, state };
}

async function resigned(room: Dealt, loser: PlayerIndex) {
  resign(room.clients[loser]!);
  const results = [];
  for (const client of room.clients) {
    await changeSeenBy(client);
    results.push(await nextOf(client, 'gameOver'));
  }
  await untilSaved(room.stub);
  return results;
}

describe('a game over two sockets', () => {
  it('ends with one result for both players', { timeout: 60_000 }, async () => {
    setClock(START);
    const room = await dealtRoom();
    const views = [room.states[0].view, room.states[1].view];
    let moves = 0;
    while (!views[0]!.result) {
      const seat = views[0]!.current;
      act(room.clients[seat]!, chooseAction(views[seat]!, 'easy', 'full-game'));
      for (const viewer of SEATS) {
        views[viewer] = (await changeSeenBy(room.clients[viewer]!)).state.view;
      }
      moves++;
      expect(moves).toBeLessThan(1000);
    }

    const results = [
      await nextOf(room.clients[0]!, 'gameOver'),
      await nextOf(room.clients[1]!, 'gameOver'),
    ];

    await untilSaved(room.stub);
    const { game, alarm } = await readStorage(room.stub);
    expect(results[0]).toEqual({
      type: 'gameOver',
      result: game!.state.result,
      startedAt: START,
      endedAt: START,
      rematchVotes: [false, false],
      rematchGameId: null,
    });
    expect(results[1]).toEqual(results[0]);
    expect(results[0]!.result.reason).toBe('completed');
    expect(alarm).toBe(START + KEEP_FINISHED_MS);
  });
});

describe('a refused move', () => {
  it('answers the sender only and changes nothing', async () => {
    const room = await dealtRoom();
    const onTurn = room.states[0].view.current;
    const waiting = onTurn === 0 ? 1 : 0;
    const before = await readStorage(room.stub);
    const refused = [
      [waiting, { type: 'draw', source: 'pile' }, 'not-your-turn'],
      [onTurn, { type: 'play', cardId: 'nope', as: { type: 'bare' }, pay: [] }, 'unknown-card'],
      [onTurn, { type: 'draw', source: 'floor', cardId: 'nope' }, 'unknown-card'],
    ] as const;

    for (const [seat, action, code] of refused) {
      act(room.clients[seat]!, action);
      expect(await nextOf(room.clients[seat]!, 'error')).toMatchObject({ code });
    }
    room.clients[onTurn]!.send(JSON.stringify({ type: 'join' }));
    expect(await nextOf(room.clients[onTurn]!, 'error')).toMatchObject({ code: 'bad-message' });

    expect(await readStorage(room.stub)).toEqual(before);
    act(room.clients[onTurn]!, { type: 'draw', source: 'pile' });
    for (const client of room.clients) {
      await changeSeenBy(client);
    }
  });

  it('refuses a move before join and before the deal', async () => {
    const { gameId, host, stub } = await createRoom();
    const client = await connect(gameId, host);
    const before = await readStorage(stub);

    act(client, { type: 'draw', source: 'pile' });
    expect(await nextOf(client, 'error')).toMatchObject({ code: 'not-joined' });
    expect(await readStorage(stub)).toEqual(before);

    client.join();
    await nextOf(client, 'joined');
    const joined = await readStorage(stub);
    act(client, { type: 'draw', source: 'pile' });
    expect(await nextOf(client, 'error')).toMatchObject({ code: 'not-started' });
    resign(client);
    expect(await nextOf(client, 'error')).toMatchObject({ code: 'not-started' });
    expect(await readStorage(stub)).toEqual(joined);
  });
});

describe('the end of a game', () => {
  it.each(SEATS)('makes the other player win when seat %i resigns', async (loser) => {
    const room = await dealtRoom();

    const results = await resigned(room, loser);

    expect(results[0]!.result).toMatchObject({
      winners: [loser === 0 ? 1 : 0],
      reason: 'resign',
    });
    expect(results[1]).toEqual(results[0]);
    expect((await readStorage(room.stub)).game!.state.result).toEqual(results[0]!.result);
  });

  it('answers game-over to a message after the end', async () => {
    const room = await dealtRoom();
    await resigned(room, 0);
    const before = await readStorage(room.stub);

    for (const client of room.clients) {
      act(client, { type: 'draw', source: 'pile' });
      expect(await nextOf(client, 'error')).toMatchObject({ code: 'game-over' });
      resign(client);
      expect(await nextOf(client, 'error')).toMatchObject({ code: 'game-over' });
    }
    expect(await readStorage(room.stub)).toEqual(before);
  });

  it('sends the final state and the result to a player who joins after the end', async () => {
    const room = await dealtRoom();
    const results = await resigned(room, 0);

    const again = await connect(room.gameId, room.players[1]);
    again.join();

    await nextOf(again, 'joined');
    expect((await nextOf(again, 'state')).view.result).toEqual(results[1]!.result);
    expect(await nextOf(again, 'gameOver')).toEqual(results[1]);
  });

  it('sets the alarm again when it runs early', async () => {
    setClock(START);
    const room = await dealtRoom();
    await resigned(room, 0);
    const before = await readStorage(room.stub);

    setClock(START + KEEP_FINISHED_MS - 1);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);
    expect(await readStorage(room.stub)).toEqual(before);

    setClock(START + KEEP_FINISHED_MS);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);
    expect(await readStorage(room.stub)).toMatchObject({ keys: [], alarm: null });
  });

  it('keeps the finished room for 24 hours', async () => {
    setClock(START);
    const room = await dealtRoom();
    await resigned(room, 0);
    expect((await readStorage(room.stub)).alarm).toBe(START + 24 * 60 * 60 * 1000);

    setClock(START + KEEP_FINISHED_MS);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    for (const client of room.clients) {
      expect(await nextOf(client, 'error')).toMatchObject({ code: 'expired' });
      expect(await client.closed).toBe(1008);
    }
    expect(await readStorage(room.stub)).toMatchObject({ keys: [], alarm: null });
  });
});
