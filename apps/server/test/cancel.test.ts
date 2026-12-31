import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

import { ORIGIN, connect, createRoom, dealtRoom, nextOf, readStorage, signIn } from './helpers.js';

const cancel = (gameId: string, headers: Record<string, string>) =>
  SELF.fetch(`${ORIGIN}/api/games/${gameId}/invite`, { method: 'DELETE', headers });

const asPlayer = ({ cookie }: { cookie: string }) => ({ cookie, origin: ORIGIN });

async function openGamesOf({ cookie }: { cookie: string }) {
  const response = await SELF.fetch(`${ORIGIN}/api/me/games`, { headers: { cookie } });
  return (await response.json<{ open: unknown[] }>()).open;
}

describe('DELETE /api/games/:id/invite', () => {
  it('ends a waiting game of its maker and turns the open page away', async () => {
    const { gameId, host, stub } = await createRoom();
    const client = await connect(gameId, host);
    client.join();
    await nextOf(client, 'joined');

    const response = await cancel(gameId, asPlayer(host));

    expect(response.status).toBe(204);
    expect((await nextOf(client, 'error')).code).toBe('expired');
    expect((await readStorage(stub)).keys).toEqual([]);
    expect(await openGamesOf(host)).toEqual([]);
  });

  it('answers 404 to somebody without a seat and keeps the game', async () => {
    const { gameId, host } = await createRoom();

    const response = await cancel(gameId, asPlayer(await signIn()));

    expect(response.status).toBe(404);
    expect(await openGamesOf(host)).toHaveLength(1);
  });

  it('answers 409 once somebody else has the second seat', async () => {
    const { gameId, players } = await dealtRoom();

    expect((await cancel(gameId, asPlayer(players[0]))).status).toBe(409);
    expect(await openGamesOf(players[0])).toHaveLength(1);
  });

  it('answers 404 for an unknown id', async () => {
    expect((await cancel('not-an-id', asPlayer(await signIn()))).status).toBe(404);
  });

  it('answers 401 to a signed-out caller and 403 to a foreign origin', async () => {
    const { gameId, host } = await createRoom();

    expect((await cancel(gameId, { origin: ORIGIN })).status).toBe(401);
    const foreign = { cookie: host.cookie, origin: 'https://evil.test' };
    expect((await cancel(gameId, foreign)).status).toBe(403);
  });
});
