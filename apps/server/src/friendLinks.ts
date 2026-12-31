import type { FriendLink, FriendLinkItem } from '@fourfold/protocol';

import { randomValue } from './cookies.js';
import { sha256Hex } from './hash.js';

export const FRIEND_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_LINKS = 5;
export const MAX_MISSES = 10;
export const MISS_WINDOW_MS = 60 * 60 * 1000;

const forgetMisses = (db: D1Database, now: number): D1PreparedStatement =>
  db.prepare('DELETE FROM friend_link_misses WHERE since <= ?').bind(now - MISS_WINDOW_MS);

export async function listFriendLinks(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<FriendLinkItem[]> {
  const { results } = await db
    .prepare(
      `SELECT id, name, made_at AS madeAt, ends_at AS endsAt, joins FROM friend_links
       WHERE player_id = ? AND ends_at > ? ORDER BY made_at DESC, rowid DESC`,
    )
    .bind(playerId, now)
    .all<FriendLinkItem>();
  return results;
}

export async function makeFriendLink(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<FriendLink | 'too-many'> {
  const code = randomValue();
  const id = crypto.randomUUID();
  const endsAt = now + FRIEND_LINK_TTL_MS;
  const [, made] = await db.batch([
    db.prepare('DELETE FROM friend_links WHERE ends_at <= ?').bind(now),
    db
      .prepare(
        `INSERT INTO friend_links (id, player_id, code_hash, made_at, ends_at)
         SELECT ?1, ?2, ?3, ?4, ?5
         WHERE (SELECT count(*) FROM friend_links WHERE player_id = ?2) < ?6`,
      )
      .bind(id, playerId, await sha256Hex(code), now, endsAt, MAX_LINKS),
    forgetMisses(db, now),
  ]);
  return made!.meta.changes > 0 ? { id, code, endsAt } : 'too-many';
}

export async function renameFriendLink(
  db: D1Database,
  playerId: string,
  id: string,
  name: string | null,
  now: number,
): Promise<boolean> {
  const { meta } = await db
    .prepare('UPDATE friend_links SET name = ? WHERE id = ? AND player_id = ? AND ends_at > ?')
    .bind(name, id, playerId, now)
    .run();
  return meta.changes > 0;
}

export async function extendFriendLink(
  db: D1Database,
  playerId: string,
  id: string,
  now: number,
): Promise<boolean> {
  const { meta } = await db
    .prepare('UPDATE friend_links SET ends_at = ? WHERE id = ? AND player_id = ? AND ends_at > ?')
    .bind(now + FRIEND_LINK_TTL_MS, id, playerId, now)
    .run();
  return meta.changes > 0;
}

export async function stopFriendLink(
  db: D1Database,
  playerId: string,
  id: string,
): Promise<boolean> {
  const { meta } = await db
    .prepare('DELETE FROM friend_links WHERE id = ? AND player_id = ?')
    .bind(id, playerId)
    .run();
  return meta.changes > 0;
}

export async function stopFriendLinks(db: D1Database, playerId: string): Promise<void> {
  await db.prepare('DELETE FROM friend_links WHERE player_id = ?').bind(playerId).run();
}

export async function ownFriendLinkId(
  db: D1Database,
  playerId: string,
  code: string,
  now: number,
): Promise<string | null> {
  const row = await db
    .prepare('SELECT id FROM friend_links WHERE player_id = ? AND code_hash = ? AND ends_at > ?')
    .bind(playerId, await sha256Hex(code), now)
    .first<{ id: string }>();
  return row?.id ?? null;
}

export type FoundLink = { ownerId: string; name: string; codeHash: string };

export async function findFriendLink(
  db: D1Database,
  playerId: string,
  code: string,
  now: number,
): Promise<FoundLink | 'not-found' | 'limited'> {
  const [, counted] = await db.batch<{ misses: number }>([
    forgetMisses(db, now),
    db
      .prepare(
        `INSERT INTO friend_link_misses (player_id, misses, since) VALUES (?1, 1, ?2)
         ON CONFLICT (player_id) DO UPDATE SET misses = min(misses + 1, ?3)
         RETURNING misses`,
      )
      .bind(playerId, now, MAX_MISSES + 1),
  ]);
  if (counted!.results[0]!.misses > MAX_MISSES) return 'limited';
  const codeHash = await sha256Hex(code);
  const link = await db
    .prepare(
      `SELECT players.id AS ownerId, players.name FROM friend_links
       JOIN players ON players.id = friend_links.player_id
       WHERE code_hash = ? AND ends_at > ?`,
    )
    .bind(codeHash, now)
    .first<{ ownerId: string; name: string }>();
  if (!link) return 'not-found';
  await db.batch([
    db
      .prepare('UPDATE friend_link_misses SET misses = misses - 1 WHERE player_id = ?')
      .bind(playerId),
    db.prepare('DELETE FROM friend_link_misses WHERE player_id = ? AND misses <= 0').bind(playerId),
  ]);
  return { ...link, codeHash };
}
