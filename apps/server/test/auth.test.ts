/// <reference types="vite/client" />
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { playerOf, sameOrigin } from '../src/auth.js';
import type { Env } from '../src/env.js';
import worker from '../src/index.js';
import { readSession } from '../src/sessions.js';
import wranglerToml from '../wrangler.toml?raw';
import { ORIGIN, signIn } from './helpers.js';

const LOCAL = 'http://localhost';
const DAY = 24 * 60 * 60 * 1000;
const allowed: Env = { ...env, DEV_SIGN_IN: 'true' };

const call = (url: string, bindings: Env = env, init: RequestInit = {}) =>
  worker.fetch(new Request(url, init), bindings);

const asked = (cookie: string, url = ORIGIN) => new Request(url, { headers: { cookie } });

const signOut = (cookie?: string, origin: string | null = ORIGIN) =>
  call(`${ORIGIN}/api/auth/signout`, env, {
    method: 'POST',
    headers: {
      ...(cookie === undefined ? {} : { cookie }),
      ...(origin === null ? {} : { origin }),
    },
  });

async function devPlayer(name: string, origin = LOCAL) {
  const auth = await playerOf(new Request(`${origin}/?dev=${encodeURIComponent(name)}`), allowed);
  expect(auth?.setCookie).toBeUndefined();
  return auth!.player;
}

const refused: [string, string, Env][] = [
  ['the variable is missing', LOCAL, env],
  ['the variable is false', LOCAL, { ...env, DEV_SIGN_IN: 'false' }],
  ['the host is the real site', 'https://fourfold.example.workers.dev', allowed],
  ['the host only starts with localhost', 'http://localhost.evil.example', allowed],
];

describe('playerOf', () => {
  it('gives the player of the session cookie', async () => {
    const { player, cookie } = await signIn();

    await expect(playerOf(asked(cookie), env)).resolves.toEqual({ player });
  });

  it('renews the cookie of a session last seen two days ago', async () => {
    const { cookie } = await signIn(Date.now() - 2 * DAY);

    const auth = await playerOf(asked(cookie), env);

    expect(auth?.setCookie).toContain(`${cookie}; HttpOnly`);
  });

  it('gives null without a session', async () => {
    await expect(playerOf(new Request(ORIGIN), env)).resolves.toBeNull();
  });
});

describe('dev sign-in', () => {
  it('gives the test player of the name, with the name already chosen', async () => {
    const ana = await devPlayer('Ana');

    expect(ana).toMatchObject({ name: 'Ana', nameChosen: true });
    expect((await devPlayer('Ana')).id).toBe(ana.id);
    expect((await devPlayer('Ana', 'http://127.0.0.1:8787')).id).toBe(ana.id);
    expect((await devPlayer('Ben')).id).not.toBe(ana.id);
  });

  it('makes one player of two first sign-ins at the same time', async () => {
    const [first, second] = await Promise.all([devPlayer('Cleo'), devPlayer('Cleo')]);

    expect(second.id).toBe(first.id);
    const { results } = await env.DB.prepare('SELECT * FROM players WHERE name = ?')
      .bind('Cleo')
      .all();
    expect(results).toHaveLength(1);
  });

  it('cuts a long name to the name rule and still tells the players apart', async () => {
    const first = await devPlayer(`${'a'.repeat(20)}1`);
    const second = await devPlayer(`${'a'.repeat(20)}2`);

    expect(first).toMatchObject({ name: 'a'.repeat(20), nameChosen: true });
    expect(second.id).not.toBe(first.id);
  });

  it('never cuts an emoji in half', async () => {
    expect((await devPlayer(`${'b'.repeat(19)}\u{1F332}`)).name).toBe('b'.repeat(19));
  });

  it.each(refused)('gives nobody when %s', async (_case, origin, bindings) => {
    await expect(playerOf(new Request(`${origin}/?dev=Mallory`), bindings)).resolves.toBeNull();

    const stored = await env.DB.prepare('SELECT * FROM identities WHERE subject = ?')
      .bind('Mallory')
      .first();
    expect(stored).toBeNull();
  });
});

describe('GET /api/auth/config', () => {
  const config = async (origin: string, bindings: Env) =>
    (await call(`${origin}/api/auth/config`, bindings)).json();

  it('offers the dev sign-in where it is allowed', async () => {
    expect(await config(LOCAL, allowed)).toMatchObject({ dev: true });
    expect(await config('http://127.0.0.1:8787', allowed)).toMatchObject({ dev: true });
  });

  it.each(refused)('does not offer it when %s', async (_case, origin, bindings) => {
    expect(await config(origin, bindings)).toMatchObject({ dev: false });
  });

  it.each([
    ['both keys', 'client-id-value', 'client-secret-value', true],
    ['no client id', undefined, 'client-secret-value', false],
    ['no client secret', 'client-id-value', undefined, false],
    ['empty keys', '', '', false],
  ])(
    'says with %s whether Google is set up, and shows no key',
    async (_case, id, secret, google) => {
      const bindings = { ...env, GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret };

      expect(await config('https://fourfold.test', bindings)).toEqual({ dev: false, google });
    },
  );
});

describe('POST /api/auth/signout', () => {
  it('ends the session and clears the cookie', async () => {
    const { cookie } = await signIn();

    const response = await signOut(cookie);

    expect(response.status).toBe(204);
    expect(response.headers.get('Set-Cookie')).toMatch(/^__Host-fourfold=;.*Max-Age=0$/);
    await expect(readSession(env.DB, asked(cookie), Date.now())).resolves.toBeNull();
    expect((await signOut(cookie)).status).toBe(401);
  });

  it('answers 401 to a signed-out caller', async () => {
    expect((await signOut()).status).toBe(401);
    expect((await signOut(`__Host-fourfold=${'A'.repeat(43)}`)).status).toBe(401);
  });

  it.each([
    ['a foreign', 'https://evil.test'],
    ['a missing', null],
  ])('answers 403 for %s Origin and keeps the session', async (_case, origin) => {
    const { player, cookie } = await signIn();

    const response = await signOut(cookie, origin);

    expect(response.status).toBe(403);
    await expect(playerOf(asked(cookie), env)).resolves.toEqual({ player });
  });
});

describe('sameOrigin', () => {
  it('compares with APP_ORIGIN instead of the request address when it is set', () => {
    const app = 'http://localhost:5173';
    const from = (origin: string) =>
      new Request('http://localhost:8787/api/auth/signout', { headers: { origin } });
    const dev = { ...env, APP_ORIGIN: app };

    expect(sameOrigin(from(app), dev)).toBe(true);
    expect(sameOrigin(from('http://localhost:8787'), dev)).toBe(false);
  });
});

describe('wrangler.toml', () => {
  it('does not set DEV_SIGN_IN, because the deploy reads it', () => {
    expect(wranglerToml).toContain('name = "fourfold"');
    expect(wranglerToml).not.toContain('DEV_SIGN_IN');
  });
});
