import { PING, PONG, parseServerMessage } from '@fourfold/protocol';
import type { ServerMessage } from '@fourfold/protocol';
import { SELF, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { expect, onTestFinished, vi } from 'vitest';

import { saveGame } from '../src/games.js';
import { findOrCreatePlayer } from '../src/players.js';
import { createSession } from '../src/sessions.js';
import { getGame, getRoom, putRoom } from '../src/storage.js';

export const ORIGIN = 'https://fourfold.test';

export function setClock(now: number) {
  const spy = vi.spyOn(Date, 'now').mockReturnValue(now);
  onTestFinished(() => spy.mockRestore());
}

export async function signIn(seenAt = Date.now(), name = 'Mira') {
  const identity = { provider: 'dev', subject: crypto.randomUUID() } as const;
  const player = await findOrCreatePlayer(env.DB, identity, name);
  const { setCookie } = await createSession(env.DB, player.id, seenAt);
  return { identity, player, cookie: setCookie.split(';')[0] as string };
}

export type SignedIn = Awaited<ReturnType<typeof signIn>>;

export async function strike({ player }: SignedIn, before: number, count = 3) {
  for (let i = 0; i < count; i++) {
    const summary = { score: 0, trees: 0, guests: 0, turns: 1 };
    await saveGame(env.DB, {
      gameId: crypto.randomUUID(),
      pace: 'live',
      startedAt: before - 1000,
      endedAt: before - 500,
      starter: 0,
      endReason: 'timeout',
      winners: [1],
      playerIds: [player.id, null],
      summaries: [
        { ...summary, timeouts: 1 },
        { ...summary, timeouts: 0 },
      ],
    });
  }
}

export const roomOf = (gameId: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));

export const postGame = (headers: Record<string, string>) =>
  SELF.fetch(`${ORIGIN}/api/games`, { method: 'POST', headers });

export async function createRoom(name = 'Ana') {
  const host = await signIn(Date.now(), name);
  const response = await postGame({ cookie: host.cookie, origin: ORIGIN });
  expect(response.status).toBe(201);
  const { gameId } = await response.json<{ gameId: string }>();
  return { gameId, host, stub: roomOf(gameId) };
}

export const upgrade = (gameId: string, headers: Record<string, string> = {}) =>
  SELF.fetch(`${ORIGIN}/api/games/${gameId}`, {
    headers: { Upgrade: 'websocket', Origin: ORIGIN, ...headers },
  });

export async function connect(gameId: string, { cookie }: SignedIn) {
  const response = await upgrade(gameId, { cookie });
  expect(response.status).toBe(101);
  const ws = response.webSocket!;
  const frames: string[] = [];
  const inbox: ServerMessage[] = [];
  const waiting: ((message: ServerMessage) => void)[] = [];
  let ponged: () => void = () => {};
  ws.addEventListener('message', (event) => {
    if (event.data === PONG) {
      ponged();
      return;
    }
    frames.push(event.data as string);
    const parsed = parseServerMessage(event.data as string);
    if (!parsed.ok) {
      throw new Error(`not a server message: ${String(event.data)}`);
    }
    const resolve = waiting.shift();
    if (resolve) {
      resolve(parsed.value);
    } else {
      inbox.push(parsed.value);
    }
  });
  const closed = new Promise<number>((resolve) => {
    ws.addEventListener('close', (event) => resolve(event.code));
  });
  ws.accept();
  return {
    frames,
    closed,
    close: () => ws.close(1000),
    send: (data: string | ArrayBuffer) => ws.send(data),
    join: () => ws.send(JSON.stringify({ type: 'join' })),
    ping: () =>
      new Promise<void>((resolve) => {
        ponged = resolve;
        ws.send(PING);
      }),
    next: () =>
      new Promise<ServerMessage>((resolve) => {
        const message = inbox.shift();
        if (message) {
          resolve(message);
        } else {
          waiting.push(resolve);
        }
      }),
  };
}

type Client = Awaited<ReturnType<typeof connect>>;

export async function nextOf<T extends ServerMessage['type']>(client: Client, type: T) {
  const message = await client.next();
  expect(message.type).toBe(type);
  return message as Extract<ServerMessage, { type: T }>;
}

export const readStorage = (stub: ReturnType<typeof roomOf>) =>
  runInDurableObject(stub, async (_room, { storage }) => ({
    room: await getRoom(storage),
    game: await getGame(storage),
    alarm: await storage.getAlarm(),
    keys: [...(await storage.list()).keys()],
  }));

export const seatVersionIsOld = (stub: ReturnType<typeof roomOf>, seat: 0 | 1) =>
  runInDurableObject(stub, async (_room, { storage }) => {
    const room = (await getRoom(storage))!;
    room.seats[seat].version = 'before-the-deploy';
    await putRoom(storage, room);
  });

export async function dealtRoom() {
  const { gameId, host, stub } = await createRoom();
  const creator = await connect(gameId, host);
  creator.join();
  await nextOf(creator, 'joined');
  const other = await signIn(Date.now(), 'Bo');
  const guest = await connect(gameId, other);
  guest.join();
  await nextOf(guest, 'joined');
  const states = [await nextOf(creator, 'state'), await nextOf(guest, 'state')] as const;
  return { gameId, stub, players: [host, other] as const, clients: [creator, guest], states };
}

export const untilSaved = (stub: ReturnType<typeof roomOf>) =>
  vi.waitFor(async () => expect((await readStorage(stub)).game!.unsaved).toBeUndefined());
