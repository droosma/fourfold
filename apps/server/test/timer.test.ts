import { describe, expect, it } from 'vitest';

import { CLAIM_QUIET_MS, IDLE_GAME_MS, KEEP_FINISHED_MS, LIVE_TURN_MS } from '../src/clock.js';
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

type Client = Awaited<ReturnType<typeof dealtRoom>>['clients'][number];

async function startedRoom() {
  setClock(START);
  const room = await dealtRoom();
  const seat = room.states[0].view.current;
  const other = seat === 0 ? 1 : 0;
  return {
    ...room,
    onTurn: { seat, client: room.clients[seat]! },
    waiting: { seat: other, client: room.clients[other]! },
  } as const;
}

type Started = Awaited<ReturnType<typeof startedRoom>>;

const claim = (client: Client) => client.send(JSON.stringify({ type: 'claimTimeout' }));

async function change(client: Client) {
  await nextOf(client, 'events');
  return nextOf(client, 'state');
}

async function draw({ onTurn, waiting }: Started) {
  onTurn.client.send(JSON.stringify({ type: 'act', action: { type: 'draw', source: 'pile' } }));
  await change(onTurn.client);
  return change(waiting.client);
}

async function expectRefused(room: Started, client: Client, code: string) {
  const before = await readStorage(room.stub);
  claim(client);
  expect(await nextOf(client, 'error')).toMatchObject({ code });
  expect(await readStorage(room.stub)).toEqual(before);
}

async function expectTimeout(room: Started, endedAt: number) {
  claim(room.waiting.client);
  for (const { client } of [room.onTurn, room.waiting]) {
    const state = await change(client);
    expect(state.deadline).toBeNull();
    expect(await nextOf(client, 'gameOver')).toMatchObject({
      result: { winners: [room.waiting.seat], reason: 'timeout' },
      endedAt,
    });
  }
  await untilSaved(room.stub);
  expect((await readStorage(room.stub)).alarm).toBe(endedAt + KEEP_FINISHED_MS);
}

describe('the turn timer', () => {
  it('starts with the deal and sets no alarm for the turn', async () => {
    const room = await startedRoom();

    expect(room.states.map((state) => state.deadline)).toEqual([
      START + LIVE_TURN_MS,
      START + LIVE_TURN_MS,
    ]);
    expect((await readStorage(room.stub)).alarm).toBe(START + IDLE_GAME_MS);
  });

  it('keeps the deadline after the first draw and renews it for the next turn', async () => {
    const room = await startedRoom();
    setClock(START + 5_000);

    expect((await draw(room)).deadline).toBe(START + LIVE_TURN_MS);
    expect((await draw(room)).deadline).toBe(START + 5_000 + LIVE_TURN_MS);
  });

  it('tells a player who comes back when the time is over', async () => {
    const room = await startedRoom();
    setClock(START + 10 * LIVE_TURN_MS);

    const again = await connect(room.gameId, room.players[room.waiting.seat]);
    again.join();
    await nextOf(again, 'joined');

    expect(await nextOf(again, 'state')).toMatchObject({
      deadline: START + LIVE_TURN_MS,
      msLeft: 0,
    });
  });
});

describe('claimTimeout', () => {
  it('is refused one second before the time is over', async () => {
    const room = await startedRoom();
    setClock(START + LIVE_TURN_MS - 1_000);

    await expectRefused(room, room.waiting.client, 'claim-too-early');
  });

  it('is refused on the own turn', async () => {
    const room = await startedRoom();
    setClock(START + LIVE_TURN_MS);

    await expectRefused(room, room.onTurn.client, 'claim-own-turn');
  });

  it('wins the game when the time is over', async () => {
    const room = await startedRoom();
    setClock(START + LIVE_TURN_MS);

    await expectTimeout(room, START + LIVE_TURN_MS);
  });

  it('is refused after a late move, which gives 60 new seconds', async () => {
    const room = await startedRoom();
    const late = START + LIVE_TURN_MS + 1_000;
    setClock(late);
    expect((await draw(room)).deadline).toBe(late + LIVE_TURN_MS);

    await expectRefused(room, room.waiting.client, 'claim-too-early');

    setClock(late + LIVE_TURN_MS);
    await expectTimeout(room, late + LIVE_TURN_MS);
  });

  it('is refused within 10 seconds after a move at the end of the time', async () => {
    const room = await startedRoom();
    const moved = START + LIVE_TURN_MS - 1_000;
    setClock(moved);
    await draw(room);

    setClock(moved + CLAIM_QUIET_MS - 1);
    await expectRefused(room, room.waiting.client, 'claim-too-early');

    setClock(moved + CLAIM_QUIET_MS);
    await expectTimeout(room, moved + CLAIM_QUIET_MS);
  });

  it('is refused before the deal', async () => {
    const { gameId, host, stub } = await createRoom();
    const creator = await connect(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');
    const before = await readStorage(stub);

    claim(creator);

    expect(await nextOf(creator, 'error')).toMatchObject({ code: 'not-started' });
    expect(await readStorage(stub)).toEqual(before);
  });

  it('is refused after the end', async () => {
    const room = await startedRoom();
    setClock(START + LIVE_TURN_MS);
    await expectTimeout(room, START + LIVE_TURN_MS);

    await expectRefused(room, room.waiting.client, 'game-over');
  });
});
