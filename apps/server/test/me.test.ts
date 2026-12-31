import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { getPlayer } from '../src/players.js';
import { ORIGIN, signIn } from './helpers.js';

const DAY = 24 * 60 * 60 * 1000;

const getMe = (cookie?: string) =>
  SELF.fetch(`${ORIGIN}/api/me`, cookie === undefined ? {} : { headers: { cookie } });

const patchMe = (body: string, cookie?: string, origin: string | null = ORIGIN) =>
  SELF.fetch(`${ORIGIN}/api/me`, {
    method: 'PATCH',
    headers: {
      ...(cookie === undefined ? {} : { cookie }),
      ...(origin === null ? {} : { origin }),
    },
    body,
  });

const MIMI = JSON.stringify({ name: 'Mimi' });

describe('GET /api/me', () => {
  it('answers 401 without a session', async () => {
    expect((await getMe()).status).toBe(401);
    expect((await getMe(`__Host-fourfold=${'A'.repeat(43)}`)).status).toBe(401);
  });

  it('gives the signed-in player and forbids caching', async () => {
    const { player, cookie } = await signIn();

    const response = await getMe(cookie);

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await response.json()).toEqual(player);
  });

  it('renews the cookie of a session last seen two days ago', async () => {
    const { cookie } = await signIn(Date.now() - 2 * DAY);

    const response = await getMe(cookie);

    expect(response.status).toBe(200);
    expect(response.headers.get('Set-Cookie')).toContain(`${cookie}; HttpOnly`);
  });
});

describe('PATCH /api/me', () => {
  it('stores a trimmed name and marks it as chosen', async () => {
    const { player, cookie } = await signIn();

    const response = await patchMe(JSON.stringify({ name: '  Mimi  ' }), cookie);

    const renamed = { ...player, name: 'Mimi', nameChosen: true };
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual(renamed);
    expect(await getPlayer(env.DB, player.id)).toEqual(renamed);
  });

  it.each([
    ['an empty name', JSON.stringify({ name: '   ' })],
    ['a name of 21 characters', JSON.stringify({ name: 'a'.repeat(21) })],
    ['a body without a name', '{}'],
    ['a field next to the name', JSON.stringify({ name: 'Mimi', nameChosen: false })],
    ['a body that is not JSON', 'name=Mimi'],
  ])('answers 400 for %s', async (_case, body) => {
    const { player, cookie } = await signIn();

    const response = await patchMe(body, cookie);

    expect(response.status).toBe(400);
    expect(await getPlayer(env.DB, player.id)).toEqual(player);
  });

  it('answers 401 without a session', async () => {
    expect((await patchMe(MIMI)).status).toBe(401);
  });

  it.each([
    ['a foreign', 'https://evil.test'],
    ['a missing', null],
  ])('answers 403 for %s Origin and keeps the name', async (_case, origin) => {
    const { player, cookie } = await signIn();

    const response = await patchMe(MIMI, cookie, origin);

    expect(response.status).toBe(403);
    expect(await getPlayer(env.DB, player.id)).toEqual(player);
  });
});

describe('the account of another player', () => {
  it('is not read, renamed or deleted by a request that names it', async () => {
    const ana = await signIn(Date.now(), 'Ana');
    const ben = await signIn(Date.now(), 'Ben');
    const headers = { cookie: ana.cookie, origin: ORIGIN };
    const asked = (method: string, body?: string) =>
      SELF.fetch(`${ORIGIN}/api/me?id=${ben.player.id}`, { method, headers, body });

    expect(await (await asked('GET')).json()).toEqual(ana.player);
    const named = JSON.stringify({ id: ben.player.id, name: 'Mimi' });
    expect((await asked('PATCH', named)).status).toBe(400);
    expect((await asked('PATCH', MIMI)).status).toBe(200);
    expect((await asked('DELETE')).status).toBe(204);

    expect(await getPlayer(env.DB, ben.player.id)).toEqual(ben.player);
    expect(await (await getMe(ben.cookie)).json()).toEqual(ben.player);
  });
});
