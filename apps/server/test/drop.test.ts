import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';

import { IDLE_GAME_MS, LIVE_TURN_MS } from '../src/clock.js';
import {
  type SignedIn,
  connect,
  createRoom,
  dealtRoom,
  nextOf,
  readStorage,
  roomOf,
  seatVersionIsOld,
  setClock,
} from './helpers.js';

const START = 1_900_000_000_000;

type Stub = ReturnType<typeof roomOf>;

async function startedRoom() {
  setClock(START);
  const room = await dealtRoom();
  const seat = room.states[0].view.current;
  const other = seat === 0 ? 1 : 0;
  return {
    ...room,
    onTurn: { seat, player: room.players[seat], client: room.clients[seat]! },
    waiting: { seat: other, player: room.players[other], client: room.clients[other]! },
  } as const;
}

async function rejoin(gameId: string, player: SignedIn) {
  const client = await connect(gameId, player);
  client.join();
  await nextOf(client, 'joined');
  return { client, state: await nextOf(client, 'state') };
}

const draw = { type: 'act', action: { type: 'draw', source: 'pile' } };

// A deploy can take a socket away without `webSocketClose`.
async function loseSilently(stub: Stub, seat: 0 | 1) {
  await seatVersionIsOld(stub, seat);
  await runInDurableObject(stub, async (_room, state) => {
    for (const socket of state.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as { seat: number };
      if (attachment.seat === seat) {
        socket.serializeAttachment({ ...attachment, seat: null });
        socket.close(1012);
      }
    }
  });
}

describe('a lost connection', () => {
  it('gives the player who comes back the same game and hand, to play on', async () => {
    const { gameId, stub, onTurn, waiting, states } = await startedRoom();
    const before = (await readStorage(stub)).game;
    setClock(START + 5_000);

    onTurn.client.close();
    const gone = await nextOf(waiting.client, 'state');
    const again = await rejoin(gameId, onTurn.player);
    const back = await nextOf(waiting.client, 'state');

    expect(gone.seats[onTurn.seat].connected).toBe(false);
    expect(back.seats[onTurn.seat].connected).toBe(true);
    expect(again.state.view).toEqual(states[onTurn.seat].view);
    expect(again.state.view.hand).toEqual(states[onTurn.seat].view.hand);
    expect(again.state.deadline).toBe(START + LIVE_TURN_MS);
    expect((await readStorage(stub)).game).toEqual(before);
    again.client.send(JSON.stringify(draw));
    await nextOf(again.client, 'events');
    expect((await nextOf(again.client, 'state')).view.step).toBe('second-draw');
  });

  it('counts a close that follows an error of the same socket once', async () => {
    const { stub, onTurn, waiting } = await startedRoom();

    await runInDurableObject(stub, async (room, state) => {
      const socket = state
        .getWebSockets()
        .find((ws) => (ws.deserializeAttachment() as { seat: number }).seat === onTurn.seat)!;
      await room.webSocketError!(socket);
      await room.webSocketClose!(socket);
    });
    waiting.client.send(JSON.stringify({ type: 'claimTimeout' }));

    await nextOf(waiting.client, 'state');
    expect(await nextOf(waiting.client, 'error')).toMatchObject({ code: 'claim-too-early' });
  });
});

describe('a newer page of a player', () => {
  it('takes over the seat, and the older one is closed and cannot move', async () => {
    const { gameId, stub, onTurn, waiting } = await startedRoom();
    const before = (await readStorage(stub)).game;

    const tab = await connect(gameId, onTurn.player);
    tab.join();
    onTurn.client.send(JSON.stringify(draw));

    expect(await onTurn.client.closed).toBe(4000);
    await nextOf(tab, 'joined');
    await nextOf(tab, 'state');
    expect((await readStorage(stub)).game).toEqual(before);
    expect((await readStorage(stub)).room!.seats[onTurn.seat].connected).toBe(true);

    tab.send(JSON.stringify(draw));
    await nextOf(waiting.client, 'events');
    expect((await nextOf(waiting.client, 'state')).seats[onTurn.seat].connected).toBe(true);
  });
});

describe('a deploy', () => {
  it('gives the player on turn 60 new seconds when a socket closes', async () => {
    const { gameId, stub, onTurn, waiting } = await startedRoom();
    await seatVersionIsOld(stub, waiting.seat);
    setClock(START + 50_000);

    waiting.client.close();

    const state = await nextOf(onTurn.client, 'state');
    expect(state.deadline).toBe(START + 50_000 + LIVE_TURN_MS);
    expect((await readStorage(stub)).room!.seats[waiting.seat]).toMatchObject({
      connected: false,
    });
    const again = await rejoin(gameId, waiting.player);
    expect(again.state.deadline).toBe(START + 50_000 + LIVE_TURN_MS);
  });

  it('treats a room that was stored without a pace as live', async () => {
    const { gameId, stub, onTurn, waiting } = await startedRoom();
    await seatVersionIsOld(stub, waiting.seat);
    await runInDurableObject(stub, async (_room, { storage }) => {
      const room = (await storage.get<object>('room'))!;
      Reflect.deleteProperty(room, 'pace');
      await storage.put('room', room);
    });
    setClock(START + 50_000);

    waiting.client.close();

    const state = await nextOf(onTurn.client, 'state');
    expect(state.deadline).toBe(START + 50_000 + LIVE_TURN_MS);
    const again = await connect(gameId, waiting.player);
    again.join();
    expect(await nextOf(again, 'joined')).toMatchObject({ pace: 'live' });
  });

  it('gives the new seconds before a claim when no close arrived', async () => {
    const { stub, onTurn, waiting } = await startedRoom();
    await loseSilently(stub, onTurn.seat);
    setClock(START + LIVE_TURN_MS);

    waiting.client.send(JSON.stringify({ type: 'claimTimeout' }));

    const state = await nextOf(waiting.client, 'state');
    expect(state.seats[onTurn.seat].connected).toBe(false);
    expect(state.deadline).toBe(START + 2 * LIVE_TURN_MS);
    expect(await nextOf(waiting.client, 'error')).toMatchObject({ code: 'claim-too-early' });
  });
});

describe('a game without a move for 24 hours', () => {
  it('ends without a result and leaves the room empty', async () => {
    const { stub, clients } = await startedRoom();
    setClock(START + IDLE_GAME_MS - 1);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await readStorage(stub)).alarm).toBe(START + IDLE_GAME_MS);

    setClock(START + IDLE_GAME_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    for (const client of clients) {
      expect(await nextOf(client, 'error')).toMatchObject({ code: 'expired' });
      expect(await client.closed).toBe(1008);
    }
    expect(await readStorage(stub)).toMatchObject({ keys: [], alarm: null });
  });

  it('keeps the room and the game at an alarm before the end', async () => {
    const { stub } = await startedRoom();
    const before = await readStorage(stub);
    setClock(START + 1_000);

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect(await readStorage(stub)).toEqual(before);
  });

  it('counts from the last move', async () => {
    const { stub, onTurn } = await startedRoom();
    setClock(START + 60_000);
    onTurn.client.send(JSON.stringify(draw));
    await nextOf(onTurn.client, 'events');

    expect((await readStorage(stub)).alarm).toBe(START + 60_000 + IDLE_GAME_MS);
  });

  it.each(['move', 'join'])('has ended for a late %s when the alarm did not run', async (what) => {
    const { gameId, stub, onTurn } = await startedRoom();
    setClock(START + IDLE_GAME_MS);

    let client = onTurn.client;
    if (what === 'join') {
      client = await connect(gameId, onTurn.player);
      client.join();
    } else {
      client.send(JSON.stringify(draw));
    }

    expect(await nextOf(client, 'error')).toMatchObject({ code: 'expired' });
    expect(await client.closed).toBe(1008);
    expect(await readStorage(stub)).toMatchObject({ keys: [] });
  });
});

describe('a page', () => {
  it('has its visibility stored on its socket', async () => {
    const { stub, onTurn } = await startedRoom();

    onTurn.client.send(JSON.stringify({ type: 'visibility', hidden: true }));

    await vi.waitFor(async () =>
      expect(
        await runInDurableObject(stub, async (_room, state) =>
          state.getWebSockets().map((ws) => ws.deserializeAttachment() as object),
        ),
      ).toContainEqual(expect.objectContaining({ seat: onTurn.seat, hidden: true })),
    );
  });

  it('gets an answer to its ping without waking the room', async () => {
    const { gameId, host, stub } = await createRoom();
    const client = await connect(gameId, host);

    await client.ping();

    await runInDurableObject(stub, async (_room, state) => {
      const [socket] = state.getWebSockets();
      expect(state.getWebSocketAutoResponseTimestamp(socket!)).not.toBeNull();
    });
  });
});
