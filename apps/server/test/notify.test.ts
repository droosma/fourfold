import { PushMessage } from '@fourfold/protocol';
import { SELF, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LIVE_TURN_MS, RELAXED_LINK_MS, RELAXED_TURN_MS, REMIND_BEFORE_MS } from '../src/clock.js';
import { base64url } from '../src/cookies.js';
import { askFriend } from '../src/friends.js';
import { PUSH_TIMEOUT_MS, notify } from '../src/push.js';
import { fromBase64url } from '../src/webPush.js';
import {
  ORIGIN,
  type SignedIn,
  connect,
  nextOf,
  readStorage,
  roomOf,
  setClock,
  signIn,
} from './helpers.js';

const START = 1_900_000_000_000;
const HOUR = 60 * 60 * 1000;
const DUE = START + RELAXED_TURN_MS - REMIND_BEFORE_MS;
const encoder = new TextEncoder();
const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;

async function newKeys(algorithm: 'ECDH' | 'ECDSA') {
  const pair = (await crypto.subtle.generateKey(
    { name: algorithm, namedCurve: 'P-256' },
    true,
    algorithm === 'ECDH' ? ['deriveBits'] : ['sign', 'verify'],
  )) as CryptoKeyPair;
  const raw = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
  return { pair, publicKey: base64url(new Uint8Array(raw)), privateKey: jwk.d! };
}

async function newDevice() {
  const { pair, publicKey } = await newKeys('ECDH');
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`,
    keys: { p256dh: publicKey, auth: base64url(crypto.getRandomValues(new Uint8Array(16))) },
    pair,
  };
}

type Device = Awaited<ReturnType<typeof newDevice>>;

const hkdf = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number) =>
  new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info },
      await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']),
      length * 8,
    ),
  );

async function decrypt(device: Device, body: Uint8Array): Promise<PushMessage> {
  const salt = body.slice(0, 16);
  const header = 21 + body[20]!;
  const sender = body.slice(21, header);
  const theirKey = await crypto.subtle.importKey('raw', sender, ECDH, false, []);
  const agreement = { name: 'ECDH', public: theirKey } as unknown as SubtleCryptoDeriveKeyAlgorithm;
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(agreement, device.pair.privateKey, 256),
  );
  const info = new Uint8Array([
    ...encoder.encode('WebPush: info\0'),
    ...fromBase64url(device.keys.p256dh),
    ...sender,
  ]);
  const ikm = await hkdf(fromBase64url(device.keys.auth), shared, info, 32);
  const key = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const iv = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aes, body.slice(header)),
  );
  return PushMessage.parse(JSON.parse(new TextDecoder().decode(plain.slice(0, -1))));
}

type Sent = { url: string; headers: Headers; body: Uint8Array; init: RequestInit };

function pushService(answer: () => Promise<Response> = async () => new Response(null)) {
  const sent: Sent[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    sent.push({
      url: String(input),
      headers: new Headers(init!.headers),
      body: init!.body as Uint8Array,
      init: init!,
    });
    return answer();
  });
  return sent;
}

const call = (method: string, path: string, { cookie }: SignedIn, body?: unknown) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie, origin: ORIGIN },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

const devices = new Map<string, Device>();

async function subscribed(name: string, turns = true) {
  const player = await signIn(Date.now(), name);
  const device = await newDevice();
  const { endpoint, keys } = device;
  const response = await call('PUT', '/api/me/push', player, { endpoint, keys, turns });
  expect(response.status).toBe(204);
  devices.set(player.player.id, device);
  return player;
}

async function received(sent: Sent[], { player }: SignedIn) {
  const device = devices.get(player.id)!;
  return Promise.all(
    sent.filter((one) => one.url === device.endpoint).map((one) => decrypt(device, one.body)),
  );
}

async function expectOnly(sent: Sent[], player: SignedIn, expected: PushMessage[] = []) {
  await notify(env, player.player.id, { kind: 'friend', from: 'Marker', friendshipId: 'marker' });
  await vi.waitFor(async () =>
    expect(await received(sent, player)).toEqual([
      ...expected,
      { body: 'Marker is now your friend', tag: 'friend:marker' },
    ]),
  );
}

async function friendshipOf({ player }: SignedIn) {
  const row = await env.DB.prepare('SELECT id FROM friendships WHERE asker_id = ?')
    .bind(player.id)
    .first<{ id: string }>();
  return row!.id;
}

async function friends(ana: SignedIn, bo: SignedIn) {
  await askFriend(env.DB, ana.player.id, bo.player.id, 0);
  await askFriend(env.DB, bo.player.id, ana.player.id, 0);
  return friendshipOf(ana);
}

type Client = Awaited<ReturnType<typeof connect>>;

async function sit(gameId: string, player: SignedIn) {
  const client = await connect(gameId, player);
  client.join();
  await nextOf(client, 'joined');
  return client;
}

async function hide(gameId: string, client: Client) {
  client.send(JSON.stringify({ type: 'visibility', hidden: true }));
  await vi.waitFor(() =>
    runInDurableObject(roomOf(gameId), (_room, ctx) => {
      expect(ctx.getWebSockets().map((ws) => ws.deserializeAttachment().hidden)).toContain(true);
    }),
  );
}

async function leave(gameId: string, client: Client, seat: 0 | 1) {
  client.close();
  await vi.waitFor(async () =>
    expect((await readStorage(roomOf(gameId))).room!.seats[seat].connected).toBe(false),
  );
}

const stored = async (gameId: string) => (await readStorage(roomOf(gameId))).game!;

async function newGame(maker: SignedIn, body: object) {
  const response = await call('POST', '/api/games', maker, body);
  expect(response.status).toBe(201);
  return (await response.json<{ gameId: string }>()).gameId;
}

async function relaxed() {
  const ana = await subscribed('Ana');
  const bo = await subscribed('Bo');
  const friendshipId = await friends(ana, bo);
  const sent = pushService();
  const gameId = await newGame(ana, { pace: 'relaxed', friendshipId });
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect((await call('POST', `/api/games/${gameId}/invite`, bo)).status).toBe(200);
  const seat = (await stored(gameId)).state.current;
  const players = [ana, bo] as const;
  const onTurn = players[seat];
  const waiting = players[seat === 0 ? 1 : 0];
  if (seat === 0) await vi.waitFor(() => expect(sent).toHaveLength(2));
  sent.length = 0;
  return { gameId, sent, ana, bo, seat, onTurn, waiting, other: (1 - seat) as 0 | 1 };
}

type Game = Awaited<ReturnType<typeof relaxed>>;

async function sitDown({ gameId }: Game, player: SignedIn) {
  const client = await sit(gameId, player);
  await nextOf(client, 'state');
  return client;
}

async function draw(client: Client) {
  client.send(JSON.stringify({ type: 'act', action: { type: 'draw', source: 'pile' } }));
  await nextOf(client, 'events');
  await nextOf(client, 'state');
}

async function playTurn(client: Client) {
  await draw(client);
  await draw(client);
}

async function alarmAt({ gameId }: Game, at: number) {
  setClock(at);
  await runDurableObjectAlarm(roomOf(gameId));
}

const yourTurn = (game: Game, from: string) => ({
  body: `Your turn against ${from}`,
  tag: `turn:${game.gameId}`,
});

beforeEach(async () => {
  setClock(START);
  const server = await newKeys('ECDSA');
  env.VAPID_PUBLIC_KEY = server.publicKey;
  env.VAPID_PRIVATE_KEY = server.privateKey;
});

afterEach(() => {
  vi.restoreAllMocks();
  delete env.VAPID_PUBLIC_KEY;
  delete env.VAPID_PRIVATE_KEY;
});

describe('your turn', () => {
  it('gives exactly one message for a turn in a closed game, and replaces it', async () => {
    const game = await relaxed();
    const { sent, onTurn, waiting } = game;
    const first = await sitDown(game, onTurn);

    await playTurn(first);

    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.headers.get('TTL')).toBe(String(RELAXED_TURN_MS / 1000));
    expect(sent[0]!.headers.get('Authorization')).toMatch(/^vapid t=.+, k=/);
    expect(sent[0]!.init.redirect).toBe('manual');
    await expectOnly(sent, waiting, [yourTurn(game, onTurn.player.name)]);

    sent.length = 0;
    const second = await sitDown(game, waiting);
    await leave(game.gameId, first, game.seat);
    await nextOf(second, 'state');
    await playTurn(second);

    await expectOnly(sent, onTurn, [yourTurn(game, waiting.player.name)]);
  });

  it('gives none to a player who sees the game', async () => {
    const game = await relaxed();
    const first = await sitDown(game, game.onTurn);
    await sitDown(game, game.waiting);
    await nextOf(first, 'state');

    await playTurn(first);

    await expectOnly(game.sent, game.waiting);
  });

  it('gives one to a player whose open page is hidden', async () => {
    const game = await relaxed();
    const first = await sitDown(game, game.onTurn);
    const second = await sitDown(game, game.waiting);
    await nextOf(first, 'state');
    await hide(game.gameId, second);

    await playTurn(first);

    await expectOnly(game.sent, game.waiting, [yourTurn(game, game.onTurn.player.name)]);
  });

  it('gives none to a device that turned turns off', async () => {
    const game = await relaxed();
    const device = devices.get(game.waiting.player.id)!;
    const { endpoint, keys } = device;
    await call('PUT', '/api/me/push', game.waiting, { endpoint, keys, turns: false });

    await playTurn(await sitDown(game, game.onTurn));
    await alarmAt(game, DUE + 1);

    await expectOnly(game.sent, game.waiting);
  });

  it('tells the maker of a link who starts and is away, at the deal', async () => {
    const ana = await subscribed('Ana');
    const bo = await subscribed('Bo');
    const sent = pushService();
    const gameId = await newGame(ana, { pace: 'relaxed' });
    await runInDurableObject(roomOf(gameId), async (_room, { storage }) => {
      const room = (await storage.get<object>('room'))!;
      await storage.put('room', { ...room, starter: 0 });
    });

    await sit(gameId, bo);

    await vi.waitFor(async () =>
      expect(await received(sent, ana)).toEqual([
        { body: 'Your turn against Bo', tag: `turn:${gameId}` },
      ]),
    );
    await expectOnly(sent, bo);
  });

  it('gives none in a live game', async () => {
    const ana = await subscribed('Ana');
    const bo = await subscribed('Bo');
    const sent = pushService();
    const gameId = await newGame(ana, {});
    const first = await sit(gameId, ana);
    const second = await sit(gameId, bo);
    await nextOf(first, 'state');
    await nextOf(second, 'state');
    const seat = (await stored(gameId)).state.current;
    await leave(gameId, seat === 0 ? second : first, seat === 0 ? 1 : 0);
    const mover = seat === 0 ? first : second;
    await nextOf(mover, 'state');

    await playTurn(mover);
    setClock(START + LIVE_TURN_MS / 2);
    await runDurableObjectAlarm(roomOf(gameId));

    expect((await stored(gameId)).remindAt).toBeUndefined();
    await expectOnly(sent, seat === 0 ? bo : ana);
  });
});

describe('the reminder', () => {
  const reminder = (game: Game) => ({
    body: `Your turn against ${game.waiting.player.name}: less than 12 hours left`,
    tag: `turn:${game.gameId}`,
  });

  it('comes once when less than 12 hours are left', async () => {
    const game = await relaxed();
    expect((await readStorage(roomOf(game.gameId))).alarm).toBe(DUE);

    await alarmAt(game, DUE - HOUR);
    await alarmAt(game, DUE + 1);
    await alarmAt(game, DUE + HOUR);

    expect((await stored(game.gameId)).remindAt).toBeUndefined();
    await expectOnly(game.sent, game.onTurn, [reminder(game)]);
  });

  it('does not come back after a move that keeps the turn', async () => {
    const game = await relaxed();
    await alarmAt(game, DUE + 1);

    await draw(await sitDown(game, game.onTurn));

    expect((await stored(game.gameId)).remindAt).toBeUndefined();
  });

  it('is set again for the next turn', async () => {
    const game = await relaxed();
    setClock(START + HOUR);

    await playTurn(await sitDown(game, game.onTurn));

    expect((await stored(game.gameId)).remindAt).toBe(DUE + HOUR);
  });

  it('does not go to a player who sees the game', async () => {
    const game = await relaxed();
    await sitDown(game, game.onTurn);

    await alarmAt(game, DUE + 1);

    await expectOnly(game.sent, game.onTurn);
  });
});

describe('requests', () => {
  it.each([
    ['live', ''],
    ['relaxed', ' · Anytime'],
  ])('tells a friend of a %s invite', async (pace, suffix) => {
    const ana = await subscribed('Ana');
    const bo = await subscribed('Bo');
    const friendshipId = await friends(ana, bo);
    const sent = pushService();

    const gameId = await newGame(ana, { pace, friendshipId });

    await vi.waitFor(() => expect(sent).toHaveLength(1));
    if (pace === 'relaxed') {
      expect(sent[0]!.headers.get('TTL')).toBe(String(RELAXED_LINK_MS / 1000));
    }
    await expectOnly(sent, bo, [
      { body: `Ana invites you to a game${suffix}`, tag: `invite:${gameId}` },
    ]);
  });

  async function resigned() {
    const game = await relaxed();
    const client = await sitDown(game, game.ana);
    client.send(JSON.stringify({ type: 'resign' }));
    for (const type of ['events', 'state', 'gameOver'] as const) await nextOf(client, type);
    return { game, client };
  }

  it('tells the other player of a rematch request, once', async () => {
    const { game, client } = await resigned();

    client.send(JSON.stringify({ type: 'rematch' }));
    await nextOf(client, 'gameOver');
    client.send(JSON.stringify({ type: 'rematch' }));

    await vi.waitFor(() => expect(game.sent).toHaveLength(1));
    await expectOnly(game.sent, game.bo, [
      { body: 'Ana wants a rematch · Anytime', tag: `rematch:${game.gameId}` },
    ]);
  });

  it('says nothing of a rematch to a player who sees the game', async () => {
    const { game, client } = await resigned();
    const other = await sit(game.gameId, game.bo);

    client.send(JSON.stringify({ type: 'rematch' }));
    await nextOf(other, 'state');

    await expectOnly(game.sent, game.bo);
  });

  it('says nothing of a rematch to a player who blocked the one who asks', async () => {
    const { game, client } = await resigned();
    const blocked = await call('POST', '/api/me/blocks', game.bo, { gameId: game.gameId });
    expect(blocked.status).toBe(204);

    client.send(JSON.stringify({ type: 'rematch' }));
    await nextOf(client, 'gameOver');
    await stored(game.gameId);

    await expectOnly(game.sent, game.bo);
  });

  async function rematchStartingWith(starter: 0 | 1) {
    const { game, client } = await resigned();
    client.send(JSON.stringify({ type: 'rematch' }));
    await nextOf(client, 'gameOver');
    await vi.waitFor(() => expect(game.sent).toHaveLength(1));
    game.sent.length = 0;
    await runInDurableObject(roomOf(game.gameId), async (_room, { storage }) => {
      const saved = (await storage.get<{ state: object }>('game'))!;
      await storage.put('game', { ...saved, state: { ...saved.state, starter: 1 - starter } });
    });
    return { game, client };
  }

  async function accept(game: Game) {
    const response = await call('POST', `/api/games/${game.gameId}/rematch`, game.bo);
    expect(response.status).toBe(200);
    return (await response.json<{ gameId: string }>()).gameId;
  }

  it('tells the starter of a rematch who is away', async () => {
    const { game, client } = await rematchStartingWith(0);
    await leave(game.gameId, client, 0);

    const gameId = await accept(game);

    await expectOnly(game.sent, game.ana, [
      { body: 'Your turn against Bo', tag: `turn:${gameId}` },
    ]);
  });

  it.each([
    ['who watches the old game', 0],
    ['who just accepted', 1],
  ] as const)('says nothing of a rematch turn to a starter %s', async (_case, starter) => {
    const { game } = await rematchStartingWith(starter);

    await accept(game);

    await expectOnly(game.sent, starter === 0 ? game.ana : game.bo);
  });

  it('tells a player of a new friend request, once', async () => {
    const ana = await subscribed('Ana');
    const bo = await subscribed('Bo');
    const sent = pushService();
    const gameId = await newGame(ana, { pace: 'relaxed' });
    await sit(gameId, bo);
    await vi.waitFor(async () => expect((await stored(gameId)).state).toBeDefined());
    sent.length = 0;
    const ask = () => call('POST', `/api/games/${gameId}/friend`, ana);

    expect((await ask()).status).toBe(200);
    expect((await ask()).status).toBe(200);

    const tag = `friend-request:${await friendshipOf(ana)}`;
    await vi.waitFor(async () =>
      expect((await received(sent, bo)).map((message) => message.tag)).toContain(tag),
    );
    await expectOnly(sent, bo, [{ body: 'Ana wants to be friends', tag }]);
  });

  it('says nothing to a player who blocked the one who asks', async () => {
    const ana = await subscribed('Ana');
    const bo = await subscribed('Bo');
    const sent = pushService();
    const gameId = await newGame(ana, { pace: 'relaxed' });
    await sit(gameId, bo);
    expect((await call('POST', '/api/me/blocks', bo, { gameId })).status).toBe(204);
    sent.length = 0;

    expect((await call('POST', `/api/games/${gameId}/friend`, ana)).status).toBe(200);

    await expectOnly(sent, bo);
  });

  it('tells the owner of a friend link that somebody used it', async () => {
    const ana = await subscribed('Ana');
    const ben = await subscribed('Ben');
    const sent = pushService();
    const made = await call('POST', '/api/me/friend-links', ana);
    const { code } = await made.json<{ code: string }>();

    const response = await call('POST', '/api/friend-link/accept', ben, { code });

    expect(response.status).toBe(204);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const tag = `friend:${await friendshipOf(ana)}`;
    await expectOnly(sent, ana, [{ body: 'Ben is now your friend', tag }]);
  });
});

describe('a match', () => {
  it('tells of the opponent for 3 days', async () => {
    const ana = await subscribed('Ana');
    const sent = pushService();

    await notify(env, ana.player.id, { kind: 'match', from: 'Bo', gameId: 'g1', pace: 'relaxed' });

    expect(await received(sent, ana)).toEqual([
      { body: 'Opponent found: a game against Bo · Anytime', tag: 'match:g1' },
    ]);
    expect(sent[0]!.headers.get('TTL')).toBe(String((3 * 24 * HOUR) / 1000));
  });
});

describe('a push service', () => {
  it('gets the address of the site of the device as the contact', async () => {
    const bo = await subscribed('Bo');
    const sent = pushService();

    await notify(env, bo.player.id, { kind: 'friend', from: 'Ana', friendshipId: 'contact' });

    const token = /^vapid t=([^,]+),/.exec(sent[0]!.headers.get('Authorization')!)![1]!;
    const claims = new TextDecoder().decode(fromBase64url(token.split('.')[1]!));
    expect(JSON.parse(claims)).toMatchObject({ sub: ORIGIN });
  });

  const marker = { kind: 'friend', from: 'Ana', friendshipId: 'marker' } as const;

  const devicesOf = async ({ player }: SignedIn) =>
    (
      await env.DB.prepare('SELECT endpoint FROM push_subscriptions WHERE player_id = ?')
        .bind(player.id)
        .all()
    ).results.length;

  it.each([404, 410])('that answers %i loses the device', async (status) => {
    const bo = await subscribed('Bo');
    pushService(async () => new Response(null, { status }));

    await notify(env, bo.player.id, marker);

    expect(await devicesOf(bo)).toBe(0);
  });

  it.each([
    ['answers an error', async () => new Response(null, { status: 500 })],
    ['cannot be reached', () => Promise.reject(new TypeError('secret address'))],
  ])('that %s keeps the device and logs no address', async (_case, answer) => {
    const bo = await subscribed('Bo');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    pushService(answer);

    await expect(notify(env, bo.player.id, marker)).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/fcm|secret address/);
    expect(await devicesOf(bo)).toBe(1);
  });

  it('that hangs does not hold up the move, and is given up after 10 seconds', async () => {
    const game = await relaxed();
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    let release = () => {};
    const hanging = new Promise<Response>((resolve) => {
      release = () => resolve(new Response(null));
    });
    const sent = pushService(() => hanging);
    const first = await sitDown(game, game.onTurn);

    await playTurn(first);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    first.send(JSON.stringify({ type: 'claimTimeout' }));

    expect(await nextOf(first, 'error')).toMatchObject({ code: 'claim-too-early' });
    expect(timeout).toHaveBeenCalledWith(PUSH_TIMEOUT_MS);
    expect(PUSH_TIMEOUT_MS).toBe(10_000);
    expect(sent[0]!.init.signal).toBeInstanceOf(AbortSignal);
    release();
  });

  it('gets nothing without the keys', async () => {
    const bo = await subscribed('Bo');
    const sent = pushService();
    delete env.VAPID_PRIVATE_KEY;

    await notify(env, bo.player.id, marker);

    expect(sent).toEqual([]);
  });
});
