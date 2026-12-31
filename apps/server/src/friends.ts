import type { FriendItem, FriendLimit, FriendStatus, MyFriends } from '@fourfold/protocol';

import { blockedPairSql, hasBlocked, hasBlockedSql } from './blocks.js';

export const MAX_FRIENDS = 100;
export const MAX_REQUESTS = 100;

type Row = {
  id: string;
  askerId: string;
  askedId: string;
  state: 'asked' | 'friends' | 'declined';
};

const COLUMNS = 'id, asker_id AS askerId, asked_id AS askedId, state';

const friendsOf = (of: string) =>
  `(SELECT COUNT(*) FROM friendships
    WHERE (asker_id = ${of} OR asked_id = ${of}) AND state = 'friends')`;

const pairRow = (db: D1Database, a: string, b: string) =>
  db
    .prepare(
      `SELECT ${COLUMNS} FROM friendships
       WHERE min(asker_id, asked_id) = min(?1, ?2) AND max(asker_id, asked_id) = max(?1, ?2)`,
    )
    .bind(a, b)
    .first<Row>();

const rowById = (db: D1Database, id: string) =>
  db.prepare(`SELECT ${COLUMNS} FROM friendships WHERE id = ?`).bind(id).first<Row>();

export async function friendById(
  db: D1Database,
  id: string,
  playerId: string,
): Promise<string | null> {
  const row = await rowById(db, id);
  if (row?.state !== 'friends') return null;
  if (row.askerId === playerId) return row.askedId;
  return row.askedId === playerId ? row.askerId : null;
}

export async function friendLimit(
  db: D1Database,
  playerId: string,
  otherId: string,
): Promise<FriendLimit | null> {
  const counts = await db
    .prepare(`SELECT ${friendsOf('?1')} AS mine, ${friendsOf('?2')} AS theirs`)
    .bind(playerId, otherId)
    .first<{ mine: number; theirs: number }>();
  if (counts!.mine >= MAX_FRIENDS) return { error: 'too-many-friends', player: 'you' };
  if (counts!.theirs >= MAX_FRIENDS) return { error: 'too-many-friends', player: 'opponent' };
  return null;
}

async function requestLimit(
  db: D1Database,
  askerId: string,
  askedId: string,
): Promise<FriendLimit> {
  const friends = await friendLimit(db, askerId, askedId);
  if (friends) return friends;
  const sent = await db
    .prepare(`SELECT COUNT(*) AS n FROM friendships WHERE asker_id = ? AND state = 'asked'`)
    .bind(askerId)
    .first<{ n: number }>();
  return { error: 'too-many-requests', player: sent!.n >= MAX_REQUESTS ? 'you' : 'opponent' };
}

async function befriend(
  db: D1Database,
  { id, askerId, askedId, state: from }: Row,
  playerId: string,
): Promise<FriendLimit | 'gone' | null> {
  const { meta } = await db
    .prepare(
      `UPDATE friendships SET state = 'friends'
       WHERE id = ?1 AND state = ?2
         AND ${friendsOf('?3')} < ?5 AND ${friendsOf('?4')} < ?5`,
    )
    .bind(id, from, askerId, askedId, MAX_FRIENDS)
    .run();
  if (meta.changes > 0) return null;
  const now = await rowById(db, id);
  if (now?.state === 'friends') return null;
  if (now?.state !== from) return 'gone';
  const otherId = playerId === askerId ? askedId : askerId;
  return (await friendLimit(db, playerId, otherId)) ?? 'gone';
}

export async function askFriend(
  db: D1Database,
  askerId: string,
  askedId: string,
  askedAt: number,
  /** Called for a new request that the asked player can see, not for a repeat. */
  onAsked?: (friendshipId: string) => void,
): Promise<'asked' | 'friend' | 'blocked' | FriendLimit> {
  if (await hasBlocked(db, askerId, askedId)) return 'blocked';
  let row = await pairRow(db, askerId, askedId);
  if (!row) {
    const id = crypto.randomUUID();
    const added = await db
      .prepare(
        `INSERT OR IGNORE INTO friendships (id, asker_id, asked_id, asked_at, state)
         SELECT ?1, ?2, ?3, ?4, IIF(${hasBlockedSql('?3', '?2')}, 'declined', 'asked')
         WHERE ${friendsOf('?2')} < ?5 AND ${friendsOf('?3')} < ?5
           AND (SELECT COUNT(*) FROM friendships WHERE asker_id = ?2 AND state = 'asked') < ?6
           AND (SELECT COUNT(*) FROM friendships WHERE asked_id = ?3 AND state = 'asked') < ?6
         RETURNING state`,
      )
      .bind(id, askerId, askedId, askedAt, MAX_FRIENDS, MAX_REQUESTS)
      .first<Pick<Row, 'state'>>();
    if (added) {
      if (added.state === 'asked') onAsked?.(id);
      return 'asked';
    }
    row = await pairRow(db, askerId, askedId);
    if (!row) return requestLimit(db, askerId, askedId);
  }
  if (row.state === 'friends') return 'friend';
  if (row.askerId === askerId) return 'asked';
  const refused = await befriend(db, row, askerId);
  if (refused === 'gone') return askFriend(db, askerId, askedId, askedAt, onAsked);
  return refused ?? 'friend';
}

export async function friendStatus(
  db: D1Database,
  playerId: string,
  otherId: string,
): Promise<FriendStatus> {
  const row = await pairRow(db, playerId, otherId);
  if (row?.state === 'friends') return 'friend';
  return row?.askerId === playerId ? 'asked' : 'none';
}

export async function friendshipIdOf(db: D1Database, a: string, b: string): Promise<string | null> {
  return (await pairRow(db, a, b))?.id ?? null;
}

export async function areFriends(db: D1Database, a: string, b: string): Promise<boolean> {
  return (await pairRow(db, a, b))?.state === 'friends';
}

export async function befriendByLink(
  db: D1Database,
  ownerId: string,
  playerId: string,
  codeHash: string,
  now: number,
): Promise<FriendLimit | 'already-friends' | 'gone' | null> {
  const [written] = await db.batch([
    db
      .prepare(
        `INSERT INTO friendships (id, asker_id, asked_id, asked_at, state)
         SELECT ?1, ?2, ?3, ?4, 'friends'
         WHERE ${friendsOf('?2')} < ?5 AND ${friendsOf('?3')} < ?5
           AND EXISTS (SELECT 1 FROM friend_links WHERE code_hash = ?6 AND ends_at > ?4)
           AND NOT ${blockedPairSql('?2', '?3')}
         ON CONFLICT DO UPDATE SET state = 'friends' WHERE state != 'friends'`,
      )
      .bind(crypto.randomUUID(), ownerId, playerId, now, MAX_FRIENDS, codeHash),
    db
      .prepare('UPDATE friend_links SET joins = joins + 1 WHERE code_hash = ? AND changes() > 0')
      .bind(codeHash),
  ]);
  if (written!.meta.changes > 0) return null;
  if (await areFriends(db, ownerId, playerId)) return 'already-friends';
  return (await friendLimit(db, playerId, ownerId)) ?? 'gone';
}

export async function acceptFriend(
  db: D1Database,
  id: string,
  playerId: string,
): Promise<FriendLimit | 'not-found' | null> {
  const row = await rowById(db, id);
  if (!row || (row.askerId !== playerId && row.askedId !== playerId)) return 'not-found';
  if (row.state === 'friends') return null;
  if (row.state !== 'asked' || row.askedId !== playerId) return 'not-found';
  const refused = await befriend(db, row, playerId);
  return refused === 'gone' ? 'not-found' : refused;
}

export async function removeFriend(db: D1Database, id: string, playerId: string): Promise<boolean> {
  const [ended, declined] = await db.batch([
    db
      .prepare(
        `DELETE FROM friendships
         WHERE id = ?1 AND (asker_id = ?2 OR asked_id = ?2) AND state = 'friends'`,
      )
      .bind(id, playerId),
    db
      .prepare(
        `UPDATE friendships SET state = 'declined'
         WHERE id = ?1 AND asked_id = ?2 AND state = 'asked'`,
      )
      .bind(id, playerId),
  ]);
  return ended!.meta.changes + declined!.meta.changes > 0;
}

export async function listFriends(db: D1Database, playerId: string): Promise<MyFriends> {
  const [friends, requests] = await db.batch<FriendItem>([
    db
      .prepare(
        `SELECT friendships.id, players.name FROM friendships
         JOIN players ON players.id =
           iif(friendships.asker_id = ?1, friendships.asked_id, friendships.asker_id)
         WHERE (friendships.asker_id = ?1 OR friendships.asked_id = ?1)
           AND friendships.state = 'friends'
         ORDER BY players.name COLLATE NOCASE, friendships.id`,
      )
      .bind(playerId),
    db
      .prepare(
        `SELECT friendships.id, players.name FROM friendships
         JOIN players ON players.id = friendships.asker_id
         WHERE friendships.asked_id = ? AND friendships.state = 'asked'
         ORDER BY friendships.asked_at DESC, friendships.id`,
      )
      .bind(playerId),
  ]);
  return { friends: friends!.results, requests: requests!.results };
}
