import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';

import { viewFor } from '@fourfold/engine';

import { IDLE_GAME_MS, JOIN_WAIT_MS } from '../src/clock.js';
import { deletePlayer } from '../src/players.js';
import {
  connect,
  createRoom,
  dealtRoom,
  nextOf,
  readStorage,
  setClock,
  signIn,
} from './helpers.js';
import { getRoom, putRoom } from '../src/storage.js';

const START = 1_900_000_000_000;

describe('join', () => {
  it('gives two connected players their own view after the deal', async () => {
    setClock(START);
    const { gameId, host, stub } = await createRoom('Zoë 山');
    const creator = await connect(gameId, host);
    creator.join();
    expect(await creator.next()).toEqual({
      type: 'joined',
      seat: 0,
      gameId,
      pace: 'live',
      opponentName: null,
      linkMsLeft: JOIN_WAIT_MS,
    });

    const guest = await connect(gameId, await signIn(Date.now(), 'Bo'));
    guest.join();
    expect(await guest.next()).toEqual({
      type: 'joined',
      seat: 1,
      gameId,
      pace: 'live',
      opponentName: 'Zoë 山',
    });

    const states = [await nextOf(creator, 'state'), await nextOf(guest, 'state')] as const;
    const { game, alarm } = await readStorage(stub);
    expect(alarm).toBe(START + IDLE_GAME_MS);
    for (const seat of [0, 1] as const) {
      expect(states[seat]).toEqual({
        type: 'state',
        view: viewFor(game!.state, seat),
        seats: [
          { name: 'Zoë 山', connected: true },
          { name: 'Bo', connected: true },
        ],
        deadline: START + 60_000,
        msLeft: 60_000,
      });
      expect(states[seat].view.hand).toEqual(game!.state.players[seat].hand);
    }
  });

  it('keeps one seat for the same player twice and does not deal', async () => {
    const { gameId, host, stub } = await createRoom();
    for (let tab = 0; tab < 2; tab++) {
      const client = await connect(gameId, host);
      client.join();
      expect(await nextOf(client, 'joined')).toMatchObject({ seat: 0 });
    }

    const { room, game } = await readStorage(stub);

    expect(room!.seats[1].playerId).toBeNull();
    expect(game).toBeUndefined();
  });

  it('sends the same game to a player who joins again after the deal', async () => {
    const { gameId, stub, players, states } = await dealtRoom();
    const before = (await readStorage(stub)).game;

    const again = await connect(gameId, players[1]);
    again.join();

    await nextOf(again, 'joined');
    expect((await nextOf(again, 'state')).view).toEqual(states[1].view);
    expect((await readStorage(stub)).game).toEqual(before);
  });

  it('refuses a third player with room-full', async () => {
    const { gameId, stub } = await dealtRoom();
    const before = await readStorage(stub);
    const third = await connect(gameId, await signIn());

    third.join();
    third.join();

    expect(await third.next()).toMatchObject({ type: 'error', code: 'room-full' });
    expect(await third.closed).toBe(1008);
    expect(await readStorage(stub)).toEqual(before);
  });

  it('tells the maker who comes back how long the link still works', async () => {
    setClock(START);
    const { gameId, host } = await createRoom();
    setClock(START + 4 * 60_000);
    const client = await connect(gameId, host);

    client.join();

    expect(await nextOf(client, 'joined')).toMatchObject({ linkMsLeft: JOIN_WAIT_MS - 4 * 60_000 });
  });

  it('refuses a player whose account is deleted for good', async () => {
    const { gameId, stub } = await createRoom();
    const late = await signIn();
    const client = await connect(gameId, late);
    await deletePlayer(env.DB, late.player.id, Date.now());

    client.join();

    expect(await client.next()).toMatchObject({ type: 'error', code: 'account-deleted' });
    expect(await client.closed).toBe(1008);
    expect((await readStorage(stub)).room!.seats[1].playerId).toBeNull();
  });

  it('refuses a move of a room that could not remove its rows', async () => {
    const { stub, clients, states } = await dealtRoom();
    const mover = clients[states[0].view.current]!;
    await runInDurableObject(stub, async (_room, { storage }) => {
      await putRoom(storage, { ...(await getRoom(storage))!, removalFailures: 1 });
    });
    const before = await readStorage(stub);

    mover.send(JSON.stringify({ type: 'act', action: { type: 'draw', source: 'pile' } }));

    expect(await mover.next()).toMatchObject({ type: 'error', code: 'expired' });
    expect(await mover.closed).toBe(1008);
    expect(await readStorage(stub)).toEqual(before);
  });

  it('waits to deal until both players are connected', async () => {
    const { gameId, host, stub } = await createRoom();
    const creator = await connect(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');
    creator.close();
    await vi.waitFor(async () =>
      expect((await readStorage(stub)).room!.seats[0].connected).toBe(false),
    );

    const guest = await connect(gameId, await signIn(Date.now(), 'Bo'));
    guest.join();
    await nextOf(guest, 'joined');
    expect((await readStorage(stub)).game).toBeUndefined();

    const back = await connect(gameId, host);
    back.join();
    await nextOf(back, 'joined');
    expect((await nextOf(back, 'state')).view.seat).toBe(0);
    expect((await nextOf(guest, 'state')).view.seat).toBe(1);
  });

  it.each([
    ['another message', JSON.stringify({ type: 'resign' })],
    ['text that is not JSON', 'join'],
    ['a binary frame', new ArrayBuffer(4)],
  ])('answers not-joined for %s before the join', async (_case, data) => {
    const { gameId, host } = await createRoom();
    const client = await connect(gameId, host);

    client.send(data);

    expect(await client.next()).toMatchObject({ type: 'error', code: 'not-joined' });
    client.join();
    await nextOf(client, 'joined');
  });

  it('answers bad-message to a second join of a seated socket', async () => {
    const { gameId, host } = await createRoom();
    const creator = await connect(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');

    creator.join();

    expect(await creator.next()).toMatchObject({ type: 'error', code: 'bad-message' });
  });
});

describe('a game that is not dealt', () => {
  it('ends 10 minutes after the last player came', async () => {
    setClock(START);
    const { gameId, host, stub } = await createRoom();
    const creator = await connect(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');
    expect((await readStorage(stub)).alarm).toBe(START + JOIN_WAIT_MS);
    creator.close();
    await vi.waitFor(async () =>
      expect((await readStorage(stub)).room!.seats[0].connected).toBe(false),
    );

    setClock(START + 60_000);
    const guest = await connect(gameId, await signIn(Date.now(), 'Bo'));
    guest.join();
    await nextOf(guest, 'joined');
    expect((await readStorage(stub)).alarm).toBe(START + 60_000 + 10 * 60 * 1000);

    // An alarm of the first 10 minutes keeps the room.
    setClock(START + JOIN_WAIT_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await readStorage(stub)).alarm).toBe(START + 60_000 + JOIN_WAIT_MS);

    setClock(START + 60_000 + JOIN_WAIT_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect(await guest.next()).toMatchObject({ type: 'error', code: 'expired' });
    expect(await guest.closed).toBe(1008);
    expect(await readStorage(stub)).toMatchObject({ keys: [], alarm: null });
  });

  it('answers expired to a player who comes after the end', async () => {
    setClock(START);
    const { gameId, host, stub } = await createRoom();
    setClock(START + JOIN_WAIT_MS);
    await runDurableObjectAlarm(stub);
    const late = await connect(gameId, host);

    late.join();

    expect(await late.next()).toMatchObject({ type: 'error', code: 'expired' });
    expect(await late.closed).toBe(1008);
  });

  it('answers expired for an id without a room', async () => {
    const client = await connect(env.GAME_ROOM.newUniqueId().toString(), await signIn());

    client.join();

    expect(await client.next()).toMatchObject({ type: 'error', code: 'expired' });
  });
});
