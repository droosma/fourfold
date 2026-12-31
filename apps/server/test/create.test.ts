import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';

import worker from '../src/index.js';
import { JOIN_WAIT_MS } from '../src/clock.js';
import { ORIGIN, createRoom, postGame, readStorage, signIn, upgrade } from './helpers.js';

describe('POST /api/games', () => {
  it('creates a room that holds the caller in seat 0', async () => {
    const { gameId, host, stub } = await createRoom();

    const { room, game, alarm } = await readStorage(stub);

    expect(room).toEqual({
      gameId,
      pace: 'live',
      createdAt: expect.any(Number),
      seats: [
        { playerId: host.player.id, name: 'Ana', connected: false },
        { playerId: null, name: null, connected: false },
      ],
    });
    expect(game).toBeUndefined();
    expect(alarm).toBe(room!.createdAt + JOIN_WAIT_MS);
  });

  it('gives every game its own id', async () => {
    const first = await createRoom();
    const second = await createRoom();

    expect(second.gameId).not.toBe(first.gameId);
  });

  it('answers 401 to a signed-out caller', async () => {
    expect((await postGame({ origin: ORIGIN })).status).toBe(401);
  });

  it('answers 403 to a foreign origin', async () => {
    const { cookie } = await signIn();

    expect((await postGame({ cookie, origin: 'https://evil.test' })).status).toBe(403);
  });

  it.each([
    ['throws', () => Promise.reject(new Error('down'))],
    ['fails', () => Promise.resolve(new Response(null, { status: 500 }))],
  ])('answers 500 and lists no game when the room setup %s', async (_how, fetch) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { cookie } = await signIn();
    const broken = {
      newUniqueId: () => env.GAME_ROOM.newUniqueId(),
      get: () => ({ fetch }),
    } as unknown as typeof env.GAME_ROOM;
    const request = new Request(`${ORIGIN}/api/games`, {
      method: 'POST',
      headers: { cookie, origin: ORIGIN },
    });

    const response = await worker.fetch(request, { ...env, GAME_ROOM: broken });

    expect(response.status).toBe(500);
    const games = await SELF.fetch(`${ORIGIN}/api/me/games`, { headers: { cookie } });
    expect(await games.json()).toMatchObject({
      open: [],
      finished: [],
      rematches: [],
      invites: [],
    });
  });
});

describe('GET /api/games/:id', () => {
  it('answers 404 for an unknown id', async () => {
    const { cookie } = await signIn();

    expect((await upgrade('not-an-id', { cookie })).status).toBe(404);
  });

  it('answers 401 to a signed-out caller', async () => {
    const { gameId } = await createRoom();

    expect((await upgrade(gameId)).status).toBe(401);
  });

  it('answers 403 to a foreign origin', async () => {
    const { gameId, host } = await createRoom();

    const response = await upgrade(gameId, { cookie: host.cookie, Origin: 'https://evil.test' });

    expect(response.status).toBe(403);
  });

  it('answers 404 without an upgrade', async () => {
    const { gameId, host } = await createRoom();

    const response = await SELF.fetch(`${ORIGIN}/api/games/${gameId}`, {
      headers: { cookie: host.cookie },
    });

    expect(response.status).toBe(404);
  });

  it('renews the cookie of an old session on the upgrade', async () => {
    const { gameId } = await createRoom();
    const { cookie } = await signIn(Date.now() - 2 * 24 * 60 * 60 * 1000);

    const response = await upgrade(gameId, { cookie });

    expect(response.status).toBe(101);
    expect(response.headers.get('Set-Cookie')).toContain(cookie);
  });
});
