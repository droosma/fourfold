import type { BlockItem } from '@fourfold/protocol';

export const MAX_BLOCKS = 200;

export const hasBlockedSql = (blocker: string, blocked: string) =>
  `EXISTS (SELECT 1 FROM blocks WHERE blocker_id = ${blocker} AND blocked_id = ${blocked})`;

export const blockedPairSql = (a: string, b: string) =>
  `(${hasBlockedSql(a, b)} OR ${hasBlockedSql(b, a)})`;

export async function isBlockedPair(db: D1Database, a: string, b: string) {
  const row = await db
    .prepare(`SELECT 1 WHERE ${blockedPairSql('?1', '?2')}`)
    .bind(a, b)
    .first();
  return row !== null;
}

export async function hasBlocked(db: D1Database, blocker: string, blocked: string) {
  const row = await db
    .prepare(`SELECT 1 WHERE ${hasBlockedSql('?1', '?2')}`)
    .bind(blocker, blocked)
    .first();
  return row !== null;
}

export async function mayBlock(db: D1Database, blocker: string, blocked: string) {
  const row = await db
    .prepare(
      `SELECT 1 WHERE ${hasBlockedSql('?1', '?2')}
         OR (SELECT COUNT(*) FROM blocks WHERE blocker_id = ?1) < ?3`,
    )
    .bind(blocker, blocked, MAX_BLOCKS)
    .first();
  return row !== null;
}

export async function addBlock(
  db: D1Database,
  blocker: string,
  blocked: string,
  now: number,
): Promise<'added' | 'too-many-blocks'> {
  const isBlocked = hasBlockedSql('?1', '?2');
  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at)
         SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM blocks WHERE blocker_id = ?1) < ?4`,
      )
      .bind(blocker, blocked, now, MAX_BLOCKS),
    ...[
      `DELETE FROM friendships WHERE ${isBlocked}
         AND ((asker_id = ?1 AND asked_id = ?2)
           OR (asker_id = ?2 AND asked_id = ?1 AND state = 'friends'))`,
      `UPDATE friendships SET state = 'declined'
       WHERE ${isBlocked} AND asker_id = ?2 AND asked_id = ?1`,
      `DELETE FROM rematch_invites WHERE ${isBlocked}
         AND ((asker_id = ?1 AND asked_id = ?2) OR (asker_id = ?2 AND asked_id = ?1))`,
    ].map((sql) => db.prepare(sql).bind(blocker, blocked)),
  ]);
  return (await hasBlocked(db, blocker, blocked)) ? 'added' : 'too-many-blocks';
}

export async function removeBlock(db: D1Database, blocker: string, blocked: string): Promise<void> {
  await db
    .prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?')
    .bind(blocker, blocked)
    .run();
}

export async function removeBlockById(
  db: D1Database,
  blocker: string,
  id: string,
): Promise<boolean> {
  const { meta } = await db
    .prepare('DELETE FROM blocks WHERE id = ? AND blocker_id = ?')
    .bind(id, blocker)
    .run();
  return meta.changes > 0;
}

export async function listBlocks(db: D1Database, blocker: string): Promise<BlockItem[]> {
  const { results } = await db
    .prepare(
      `SELECT blocks.id, players.name, blocks.created_at AS blockedAt FROM blocks
       JOIN players ON players.id = blocks.blocked_id
       WHERE blocks.blocker_id = ?
       ORDER BY blocks.created_at DESC, blocks.id`,
    )
    .bind(blocker)
    .all<BlockItem>();
  return results;
}
