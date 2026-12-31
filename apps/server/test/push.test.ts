import { PushConfig } from '@fourfold/protocol';
import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MAX_SUBSCRIPTIONS, addSubscription, allowedEndpoint } from '../src/push.js';
import { createSession } from '../src/sessions.js';
import { base64url } from '../src/cookies.js';
import { ORIGIN, type SignedIn, setClock, signIn } from './helpers.js';

const DAY = 24 * 60 * 60 * 1000;

const bytes = (length: number, first: number) => {
  const value = new Uint8Array(length);
  value[0] = first;
  return base64url(value);
};

const keys = { p256dh: bytes(65, 4), auth: bytes(16, 1) };

const newDevice = () => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`,
  keys,
  turns: true,
});

const call = (method: string, cookie: string, body: unknown, origin = ORIGIN) =>
  SELF.fetch(`${ORIGIN}/api/me/push`, {
    method,
    headers: { cookie, origin },
    body: JSON.stringify(body),
  });

async function subscribed({ cookie }: SignedIn, device = newDevice()) {
  expect((await call('PUT', cookie, device)).status).toBe(204);
  return device.endpoint;
}

const stored = async () =>
  (
    await env.DB.prepare(
      'SELECT endpoint, player_id, turns FROM push_subscriptions ORDER BY created_at, endpoint',
    ).all<{ endpoint: string; player_id: string; turns: number }>()
  ).results;

const endpointsOf = async ({ player }: SignedIn) =>
  (await stored()).filter((row) => row.player_id === player.id).map((row) => row.endpoint);

const signOut = (cookie: string) =>
  SELF.fetch(`${ORIGIN}/api/auth/signout`, {
    method: 'POST',
    headers: { cookie, origin: ORIGIN },
  });

async function publicKey() {
  const response = await SELF.fetch(`${ORIGIN}/api/push`);
  expect(response.status).toBe(200);
  return PushConfig.parse(await response.json()).publicKey;
}

beforeEach(async () => {
  env.VAPID_PUBLIC_KEY = 'the-public-key';
  env.VAPID_PRIVATE_KEY = 'the-private-key';
  await env.DB.prepare('DELETE FROM push_subscriptions').run();
});

afterEach(() => {
  delete env.VAPID_PUBLIC_KEY;
  delete env.VAPID_PRIVATE_KEY;
});

describe('allowedEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
  ])('takes %s', (endpoint) => {
    expect(allowedEndpoint(endpoint)).toBe(true);
  });

  it.each([
    'https://example.com/send',
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/abc',
    'https://user@fcm.googleapis.com/abc',
    'https://:secret@fcm.googleapis.com/abc',
    'https://fcm.googleapis.com.evil.test/abc',
    'https://fcm.googleapis.com@evil.test/abc',
    'https://evilpush.apple.com/abc',
    'https://evil.test/.push.apple.com',
    'https://127.0.0.1/abc',
    'https://[::1]/abc',
    'not a url',
  ])('refuses %s', (endpoint) => {
    expect(allowedEndpoint(endpoint)).toBe(false);
  });
});

describe('the subscriptions', () => {
  it('gives the public key and stores the device with its choice about turns', async () => {
    const mira = await signIn();
    const device = { ...newDevice(), turns: false };

    await subscribed(mira, device);

    expect(await publicKey()).toBe('the-public-key');
    expect(await stored()).toEqual([
      { endpoint: device.endpoint, player_id: mira.player.id, turns: 0 },
    ]);
  });

  it('refuses the address of another site, keys of another form and a bad body', async () => {
    const { cookie } = await signIn();
    const bad = [
      { ...newDevice(), endpoint: 'https://evil.test/send' },
      { ...newDevice(), keys: { ...keys, p256dh: bytes(65, 3) } },
      { ...newDevice(), keys: { ...keys, auth: bytes(15, 1) } },
      { ...newDevice(), keys: { ...keys, auth: 'a' } },
      { endpoint: newDevice().endpoint, keys },
    ];

    for (const body of bad) {
      expect((await call('PUT', cookie, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await call('DELETE', cookie, {})).status).toBe(400);
    expect(await stored()).toEqual([]);
  });

  it(`replaces the oldest with device ${MAX_SUBSCRIPTIONS + 1}`, async () => {
    const mira = await signIn();
    const endpoints: string[] = [];

    for (let at = 0; at <= MAX_SUBSCRIPTIONS; at++) {
      setClock(Date.now() + 1000);
      endpoints.push(await subscribed(mira));
    }

    expect(await endpointsOf(mira)).toEqual(endpoints.slice(1));
  });

  it('moves a device to the player who turns it on last', async () => {
    const [mira, bo] = [await signIn(), await signIn(Date.now(), 'Bo')];
    const device = newDevice();

    await subscribed(mira, device);
    await subscribed(bo, device);

    expect(await endpointsOf(mira)).toEqual([]);
    expect(await endpointsOf(bo)).toEqual([device.endpoint]);
  });

  it('turns off only a device of the player', async () => {
    const [mira, bo] = [await signIn(), await signIn(Date.now(), 'Bo')];
    const [one, two] = [await subscribed(mira), await subscribed(mira)];

    expect((await call('DELETE', bo.cookie, { endpoint: one })).status).toBe(204);
    expect((await endpointsOf(mira)).sort()).toEqual([one, two].sort());
    expect((await call('DELETE', mira.cookie, { endpoint: one })).status).toBe(204);
    expect(await endpointsOf(mira)).toEqual([two]);
  });

  it('needs a session and the app itself', async () => {
    const { cookie } = await signIn();

    expect((await call('PUT', '', newDevice())).status).toBe(401);
    expect((await call('PUT', cookie, newDevice(), 'https://evil.test')).status).toBe(403);
    expect(await stored()).toEqual([]);
  });

  it('removes at sign out the device of that session only', async () => {
    const mira = await signIn();
    const { setCookie } = await createSession(env.DB, mira.player.id, Date.now());
    const laptop = { ...mira, cookie: setCookie.split(';')[0] as string };
    await subscribed(mira);
    const kept = await subscribed(laptop);

    expect((await signOut(mira.cookie)).status).toBe(204);

    expect(await endpointsOf(mira)).toEqual([kept]);
  });

  it('stores no device for a session that ended in the meantime', async () => {
    const mira = await signIn();

    await addSubscription(env.DB, mira.player.id, newDevice(), 'ended', ORIGIN, Date.now());

    expect(await stored()).toEqual([]);
  });

  it('removes the devices with the account', async () => {
    const mira = await signIn();
    await subscribed(mira);

    const response = await SELF.fetch(`${ORIGIN}/api/me`, {
      method: 'DELETE',
      headers: { cookie: mira.cookie, origin: ORIGIN },
    });

    expect(response.status).toBe(204);
    expect(await stored()).toEqual([]);
  });

  it.each([
    [
      'its next request',
      async ({ cookie }: SignedIn) => {
        await SELF.fetch(`${ORIGIN}/api/me`, { headers: { cookie } });
      },
    ],
    [
      'a later sign-in',
      async () => {
        await signIn(Date.now(), 'Bo');
      },
    ],
  ])('removes the device of a session that ran out at %s', async (_case, then) => {
    const mira = await signIn();
    await subscribed(mira);
    setClock(Date.now() + 31 * DAY);

    await then(mira);

    expect(await stored()).toEqual([]);
  });
});

describe('without keys', () => {
  it.each(['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'] as const)(
    'offers nothing and takes no device without %s',
    async (name) => {
      delete env[name];
      const { cookie } = await signIn();

      expect(await publicKey()).toBeNull();
      expect((await call('PUT', cookie, newDevice())).status).toBe(409);
      expect((await call('DELETE', cookie, newDevice())).status).toBe(204);
      expect(await stored()).toEqual([]);
    },
  );
});
