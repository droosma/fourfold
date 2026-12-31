import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';

import { MyFriends, MyGames, SIGN_MS, VISIBLE_HEADER } from '@fourfold/protocol';

import { askFriend, removeFriend } from '../src/friends.js';
import { claimOpenGame } from '../src/openGames.js';
import { patchMe } from '../src/me.js';
import { ONLINE_MS, SIGN_EVERY_MS } from '../src/presence.js';
import { ORIGIN, type SignedIn, connect, nextOf, setClock, signIn } from './helpers.js';

const START = 1_800_000_000_000;

const call = (
  method: string,
  path: string,
  { cookie }: SignedIn,
  body?: unknown,
  headers: Record<string, string> = {},
) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie, origin: ORIGIN, ...headers },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

async function poll(player: SignedIn, visible = true) {
  const headers: Record<string, string> = visible ? { [VISIBLE_HEADER]: '1' } : {};
  const response = await call('GET', '/api/me/games', player, undefined, headers);
  expect(response.status).toBe(200);
}

const showOnline = async (player: SignedIn, on: boolean) => {
  const response = await call('PATCH', '/api/me', player, { showOnline: on });
  expect(await response.json()).toMatchObject({ showOnline: on });
};

const seenAt = async ({ player }: SignedIn) =>
  (await env.DB.prepare('SELECT seen_at FROM players WHERE id = ?')
    .bind(player.id)
    .first<{ seen_at: number | null }>())!.seen_at;

const friendsOf = async (player: SignedIn) =>
  MyFriends.parse(await (await call('GET', '/api/me/friends', player)).json());

const seen = async (player: SignedIn) =>
  (await friendsOf(player)).friends.map(({ name, presence }) => [name, presence ?? 'away']);

const named = (name: string) => signIn(Date.now(), name);

async function befriend(a: SignedIn, b: SignedIn) {
  await askFriend(env.DB, a.player.id, b.player.id, START);
  await askFriend(env.DB, b.player.id, a.player.id, START);
}

async function two() {
  setClock(START);
  const [ana, ben] = [await named('Ana'), await named('Ben')];
  await befriend(ana, ben);
  return { ana, ben };
}

describe('who is online', () => {
  it('shows a friend whose page is visible, until 90 seconds after the last sign', async () => {
    const { ana, ben } = await two();
    expect(await seen(ana)).toEqual([['Ben', 'away']]);

    await poll(ben);
    expect(await seen(ana)).toEqual([['Ben', 'online']]);

    setClock(START + ONLINE_MS - 1);
    expect(await seen(ana)).toEqual([['Ben', 'online']]);
    setClock(START + ONLINE_MS);
    expect(await seen(ana)).toEqual([['Ben', 'away']]);
  });

  it.each([0, SIGN_EVERY_MS - 1, SIGN_EVERY_MS])(
    'never shows a visible page as away, after another device wrote %i ms before',
    async (before) => {
      const { ana, ben } = await two();
      await poll(ben);

      for (let at = before; at <= before + 5 * SIGN_MS; at += SIGN_MS) {
        setClock(START + at);
        await poll(ben);
        setClock(START + at + SIGN_MS - 1);
        expect(await seen(ana)).toEqual([['Ben', 'online']]);
      }
    },
  );

  it('keeps a visible page online when its signs arrive unevenly', async () => {
    const { ana, ben } = await two();
    await poll(ben);
    setClock(START + 29_999);
    await poll(ben);

    setClock(START + 29_999 + SIGN_MS + 2_000);

    expect(await seen(ana)).toEqual([['Ben', 'online']]);
  });

  it('takes no sign of life from a hidden page', async () => {
    const { ana, ben } = await two();

    await poll(ben, false);

    expect(await seenAt(ben)).toBeNull();
    expect(await seen(ana)).toEqual([['Ben', 'away']]);
  });

  it('still loads the games when the sign of life cannot be written', async () => {
    const { ben } = await two();
    const prepare = env.DB.prepare.bind(env.DB);
    const failing = vi.spyOn(env.DB, 'prepare').mockImplementation((sql) => {
      if (sql.includes('UPDATE players SET seen_at')) throw new Error('D1 daily limit');
      return prepare(sql);
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await call('GET', '/api/me/games', ben, undefined, { [VISIBLE_HEADER]: '1' });
    failing.mockRestore();

    expect(response.status).toBe(200);
    expect(MyGames.parse(await response.json()).open).toEqual([]);
    expect(log).toHaveBeenCalledWith('could not store the sign of life', expect.any(Error));
    expect(await seenAt(ben)).toBeNull();
    log.mockRestore();
  });

  it('shows a friend as online when the room of their live game does not answer', async () => {
    const { ana, ben } = await two();
    await poll(ben);
    await claimOpenGame(
      env.DB,
      env.GAME_ROOM.newUniqueId().toString(),
      ben.player.id,
      START,
      'live',
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = vi.spyOn(env.GAME_ROOM, 'get').mockReturnValue({
      fetch: () => Promise.reject(new Error('no room')),
    } as unknown as ReturnType<typeof env.GAME_ROOM.get>);

    const response = await call('GET', '/api/me/friends', ana);
    room.mockRestore();

    expect(response.status).toBe(200);
    expect(MyFriends.parse(await response.json()).friends).toMatchObject([
      { name: 'Ben', presence: 'online' },
    ]);
    expect(log).toHaveBeenCalledWith('could not ask the room', expect.any(Error));
    log.mockRestore();
  });

  it('answers 401 to the switch of a player who is gone', async () => {
    const { ben } = await two();
    const request = new Request(`${ORIGIN}/api/me`, {
      method: 'PATCH',
      body: JSON.stringify({ showOnline: false }),
    });

    const response = await patchMe(request, env, { ...ben.player, id: crypto.randomUUID() });

    expect(response.status).toBe(401);
  });

  it('writes the sign of life at most once in 25 seconds, from all devices together', async () => {
    const { ben } = await two();
    await poll(ben);

    setClock(START + SIGN_EVERY_MS - 1);
    await poll(ben);
    expect(await seenAt(ben)).toBe(START);

    setClock(START + SIGN_EVERY_MS);
    await poll(ben);
    expect(await seenAt(ben)).toBe(START + SIGN_EVERY_MS);
  });

  it('holds no time in any reply', async () => {
    const { ana, ben } = await two();
    await poll(ben);

    const friends = await (await call('GET', '/api/me/friends', ana)).json<MyFriends>();
    const me = await (await call('GET', '/api/me', ben)).text();

    expect(friends).toStrictEqual({
      friends: [{ id: expect.any(String), name: 'Ben', presence: 'online' }],
      requests: [],
    });
    expect(me).not.toContain('seen');
  });

  it('shows nobody who is not a friend, or no longer one', async () => {
    const { ana, ben } = await two();
    const cas = await named('Cas');
    await askFriend(env.DB, cas.player.id, ana.player.id, START);
    await poll(ben);
    await poll(cas);

    const friends = await friendsOf(ana);
    expect(friends.requests).toStrictEqual([{ id: expect.any(String), name: 'Cas' }]);
    expect(await seen(cas)).toEqual([]);

    await removeFriend(env.DB, friends.friends[0]!.id, ana.player.id);
    expect(await seen(ana)).toEqual([]);
    expect(await seen(ben)).toEqual([]);
  });

  it('shows nothing of a player who turned it off, who still sees others', async () => {
    const { ana, ben } = await two();
    await poll(ana);
    await poll(ben);

    await showOnline(ben, false);
    await poll(ben);

    expect(await seenAt(ben)).toBeNull();
    expect(await seen(ana)).toEqual([['Ben', 'away']]);
    expect(await seen(ben)).toEqual([['Ana', 'online']]);

    await showOnline(ben, true);
    await poll(ben);
    expect(await seen(ana)).toEqual([['Ben', 'online']]);
  });

  it('lists who is online first, then by name', async () => {
    const { ana } = await two();
    const [cas, dee, eve] = [await named('cas'), await named('Dee'), await named('Eve')];
    for (const friend of [eve, cas, dee]) await befriend(ana, friend);
    await poll(eve);
    await poll(cas);

    expect(await seen(ana)).toEqual([
      ['cas', 'online'],
      ['Eve', 'online'],
      ['Ben', 'away'],
      ['Dee', 'away'],
    ]);
  });
});

describe('a friend in a game', () => {
  const join = async (gameId: string, player: SignedIn) => {
    const client = await connect(gameId, player);
    client.join();
    await nextOf(client, 'joined');
    return client;
  };

  async function create(player: SignedIn, body: object = {}) {
    const response = await call('POST', '/api/games', player, body);
    expect(response.status).toBe(201);
    return (await response.json<{ gameId: string }>()).gameId;
  }

  async function dealt(host: SignedIn) {
    const gameId = await create(host);
    const first = await join(gameId, host);
    const second = await join(gameId, await named('Cas'));
    await nextOf(first, 'state');
    await nextOf(second, 'state');
    return [first, second] as const;
  }

  it('is in a game while connected to a running live game', async () => {
    const { ana, ben } = await two();
    const gameId = await create(ben);
    const host = await join(gameId, ben);
    await poll(ben);
    expect(await seen(ana)).toEqual([['Ben', 'online']]);

    const guest = await join(gameId, await named('Cas'));
    await nextOf(host, 'state');
    await nextOf(guest, 'state');
    expect(await seen(ana)).toEqual([['Ben', 'in-game']]);

    setClock(START + ONLINE_MS);
    expect(await seen(ana)).toEqual([['Ben', 'away']]);

    await poll(ben);
    host.close();
    await nextOf(guest, 'state');
    expect(await seen(ana)).toEqual([['Ben', 'online']]);
  });

  it('is only online after the game ended', async () => {
    const { ana, ben } = await two();
    const [host, guest] = await dealt(ben);
    await poll(ben);

    host.send(JSON.stringify({ type: 'resign' }));
    await nextOf(guest, 'events');
    await nextOf(guest, 'state');
    await nextOf(guest, 'gameOver');

    expect(await seen(ana)).toEqual([['Ben', 'online']]);
  });

  it('is only online in a relaxed game', async () => {
    const { ana, ben } = await two();
    const { friends } = await friendsOf(ana);
    const gameId = await create(ana, { friendshipId: friends[0]!.id, pace: 'relaxed' });
    expect((await call('POST', `/api/games/${gameId}/invite`, ben)).status).toBe(200);
    await join(gameId, ben);
    await poll(ben);

    expect(await seen(ana)).toEqual([['Ben', 'online']]);
  });
});
