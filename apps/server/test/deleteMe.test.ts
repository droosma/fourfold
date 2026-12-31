import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import worker from '../src/index.js';
import { deleteMe } from '../src/me.js';
import { findOrCreatePlayer, getPlayer } from '../src/players.js';
import { createSession } from '../src/sessions.js';
import { ORIGIN, signIn } from './helpers.js';

const DAY = 24 * 60 * 60 * 1000;

const getMe = (cookie: string) => SELF.fetch(`${ORIGIN}/api/me`, { headers: { cookie } });

const deletion = (cookie: string, origin = ORIGIN) =>
  new Request(`${ORIGIN}/api/me`, { method: 'DELETE', headers: { cookie, origin } });

const deleteAccount = (cookie: string, origin?: string) => SELF.fetch(deletion(cookie, origin));

async function dump(): Promise<Record<string, string>> {
  const { results: tables } = await env.DB.prepare(
    `SELECT name FROM sqlite_master WHERE type = 'table'
       AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != 'd1_migrations'`,
  ).all<{ name: string }>();
  const dumped: Record<string, string> = {};
  for (const { name } of tables) {
    const { results } = await env.DB.prepare(`SELECT * FROM "${name}"`).all();
    dumped[name] = JSON.stringify(results);
  }
  return dumped;
}

async function accountWithTwoDevices() {
  const { identity, player, cookie: phone } = await signIn();
  const { setCookie } = await createSession(env.DB, player.id, Date.now());
  const laptop = setCookie.split(';')[0] as string;
  return { identity, player, phone, laptop };
}

describe('DELETE /api/me', () => {
  it('leaves no row of the player in any table', async () => {
    const { identity, player, phone } = await accountWithTwoDevices();
    const other = await signIn();
    const secrets = [player.id, identity.subject];
    await env.DB.prepare('INSERT INTO open_games (game_id, player_id, opened_at) VALUES (?, ?, ?)')
      .bind('stale', player.id, Date.now() - 2 * DAY)
      .run();
    await env.DB.prepare(
      `INSERT INTO friendships (id, asker_id, asked_id, asked_at, state)
       VALUES ('theirs', ?, ?, 0, 'friends')`,
    )
      .bind(other.player.id, player.id)
      .run();
    await env.DB.prepare(
      'INSERT INTO friend_links (code_hash, player_id, ends_at, made_at) VALUES (?, ?, 0, 0)',
    )
      .bind('hash', player.id)
      .run();
    await env.DB.prepare(
      'INSERT INTO friend_link_misses (player_id, misses, since) VALUES (?, 1, 0)',
    )
      .bind(player.id)
      .run();
    await env.DB.prepare(
      `INSERT INTO push_subscriptions
       (endpoint, player_id, p256dh, auth, turns, created_at) VALUES ('device', ?, '', '', 1, 0)`,
    )
      .bind(player.id)
      .run();
    await env.DB.prepare(
      'INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?1, ?2, 0), (?2, ?1, 0)',
    )
      .bind(player.id, other.player.id)
      .run();
    await env.DB.prepare(
      `INSERT INTO game_invites (game_id, asker_id, asked_id, pace, asked_at, expires_at)
       VALUES ('gone', ?, ?, 'live', 0, 0)`,
    )
      .bind(other.player.id, player.id)
      .run();
    await env.DB.prepare('INSERT INTO searches (player_id, asked_at, struck) VALUES (?, 0, 0)')
      .bind(player.id)
      .run();
    await env.DB.prepare('UPDATE players SET last_stranger_id = ? WHERE id = ?')
      .bind(player.id, other.player.id)
      .run();
    const before = Object.values(await dump()).join();
    for (const secret of secrets) expect(before).toContain(secret);

    const response = await deleteAccount(phone);

    expect(response.status).toBe(204);
    expect(response.headers.get('Set-Cookie')).toMatch(/^__Host-fourfold=;.*Max-Age=0$/);
    const after = await dump();
    expect(Object.keys(after).sort()).toEqual([
      'blocks',
      'friend_link_misses',
      'friend_links',
      'friendships',
      'game_invites',
      'game_players',
      'games',
      'identities',
      'open_games',
      'players',
      'push_subscriptions',
      'rematch_invites',
      'searches',
      'sessions',
    ]);
    for (const [table, rows] of Object.entries(after)) {
      for (const secret of secrets) expect(rows, table).not.toContain(secret);
    }
    expect((await getMe(other.cookie)).status).toBe(200);
  });

  it('gives 401 to each session of the deleted player', async () => {
    const { phone, laptop } = await accountWithTwoDevices();

    await deleteAccount(phone);

    expect((await getMe(phone)).status).toBe(401);
    expect((await getMe(laptop)).status).toBe(401);
  });

  it('makes a new player at the next sign-in', async () => {
    const { identity, player, phone } = await accountWithTwoDevices();

    await deleteAccount(phone);
    const again = await findOrCreatePlayer(env.DB, identity, 'Ana');

    expect(again.id).not.toBe(player.id);
    expect(again).toMatchObject({ name: 'Ana', nameChosen: false });
  });

  it('only clears the cookie, also when the session was due for renewal', async () => {
    const { cookie } = await signIn(Date.now() - 2 * DAY);

    const response = await deleteAccount(cookie);

    expect(response.status).toBe(204);
    expect(response.headers.get('Set-Cookie')).toMatch(/^__Host-fourfold=;[^,]*Max-Age=0$/);
  });

  it('deletes nothing when one of the deletes fails', async () => {
    const { phone } = await accountWithTwoDevices();
    const before = await dump();
    await env.DB.prepare(
      "CREATE TRIGGER keep_players BEFORE DELETE ON players BEGIN SELECT RAISE(ABORT, 'no'); END",
    ).run();

    try {
      await expect(worker.fetch(deletion(phone), env)).rejects.toThrow();

      expect(await dump()).toEqual(before);
    } finally {
      await env.DB.prepare('DROP TRIGGER keep_players').run();
    }
  });

  it('answers 403 for a foreign Origin and deletes nothing', async () => {
    const { player, cookie } = await signIn();

    const response = await deleteAccount(cookie, 'https://evil.test');

    expect(response.status).toBe(403);
    expect(await getPlayer(env.DB, player.id)).toEqual(player);
  });

  it('answers 204 for a player who is already gone', async () => {
    const { player } = await signIn();

    expect((await deleteMe(env, player)).status).toBe(204);
    expect((await deleteMe(env, player)).status).toBe(204);
  });

  it('answers 401 without a session', async () => {
    expect((await deleteAccount('')).status).toBe(401);
  });
});
