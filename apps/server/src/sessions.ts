import { hostCookie, randomValue, readCookie } from './cookies.js';
import { sha256Hex } from './hash.js';

const COOKIE = '__Host-fourfold';
const DAY_MS = 24 * 60 * 60 * 1000;
const LIFETIME_DAYS = 30;
const VALUE = /^[A-Za-z0-9_-]{43}$/;

const sessionCookie = (value: string) => hostCookie(COOKIE, value, LIFETIME_DAYS * 24 * 60 * 60);

function cookieValue(request: Request): string | null {
  const value = readCookie(request, COOKIE);
  return value !== null && VALUE.test(value) ? value : null;
}

export async function sessionHash(request: Request): Promise<string | null> {
  const value = cookieValue(request);
  return value === null ? null : sha256Hex(value);
}

async function deleteSession(db: D1Database, hash: string): Promise<void> {
  await db.batch(
    [
      'DELETE FROM push_subscriptions WHERE session = ?',
      'DELETE FROM sessions WHERE token_hash = ?',
    ].map((sql) => db.prepare(sql).bind(hash)),
  );
}

async function deleteExpiredSessions(db: D1Database, now: number): Promise<void> {
  try {
    await db.batch(
      [
        `DELETE FROM push_subscriptions WHERE session IN
         (SELECT token_hash FROM sessions WHERE seen_at < ?)`,
        'DELETE FROM sessions WHERE seen_at < ?',
      ].map((sql) => db.prepare(sql).bind(now - LIFETIME_DAYS * DAY_MS)),
    );
  } catch (error) {
    console.error('could not delete the expired sessions', error);
  }
}

export const clearedSessionCookie = () => hostCookie(COOKIE, '', 0);

export async function createSession(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<{ setCookie: string }> {
  const value = randomValue();
  await db
    .prepare(
      'INSERT INTO sessions (token_hash, player_id, created_at, seen_at) VALUES (?, ?, ?, ?)',
    )
    .bind(await sha256Hex(value), playerId, now, now)
    .run();
  await deleteExpiredSessions(db, now);
  return { setCookie: sessionCookie(value) };
}

export async function readSession(
  db: D1Database,
  request: Request,
  now: number,
): Promise<{ playerId: string; setCookie?: string } | null> {
  const value = cookieValue(request);
  if (value === null) {
    return null;
  }
  const hash = await sha256Hex(value);
  const session = await db
    .prepare('SELECT player_id, seen_at FROM sessions WHERE token_hash = ?')
    .bind(hash)
    .first<{ player_id: string; seen_at: number }>();
  if (session === null) {
    return null;
  }
  const age = now - session.seen_at;
  if (age > LIFETIME_DAYS * DAY_MS) {
    await deleteSession(db, hash);
    return null;
  }
  if (age <= DAY_MS) {
    return { playerId: session.player_id };
  }
  await db.prepare('UPDATE sessions SET seen_at = ? WHERE token_hash = ?').bind(now, hash).run();
  return { playerId: session.player_id, setCookie: sessionCookie(value) };
}

export async function endSession(db: D1Database, request: Request): Promise<{ setCookie: string }> {
  const hash = await sessionHash(request);
  if (hash !== null) {
    await deleteSession(db, hash);
  }
  return { setCookie: clearedSessionCookie() };
}
