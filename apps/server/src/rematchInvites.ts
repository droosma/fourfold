import type { Pace, RematchItem } from '@fourfold/protocol';

import { hasBlockedSql } from './blocks.js';

export type RematchInvite = {
  gameId: string;
  askerId: string;
  askedId: string;
  pace: Pace;
  askedAt: number;
  expiresAt: number;
};

export async function putRematchInvite(
  db: D1Database,
  { gameId, askerId, askedId, pace, askedAt, expiresAt }: RematchInvite,
): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM rematch_invites WHERE expires_at <= ?').bind(askedAt),
    db
      .prepare(
        `INSERT OR REPLACE INTO rematch_invites
           (game_id, asker_id, asked_id, pace, asked_at, expires_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE NOT ${hasBlockedSql('?3', '?2')}`,
      )
      .bind(gameId, askerId, askedId, pace, askedAt, expiresAt),
  ]);
}

export async function removeRematchInvite(db: D1Database, gameId: string): Promise<void> {
  await db.prepare('DELETE FROM rematch_invites WHERE game_id = ?').bind(gameId).run();
}

export async function listRematchItems(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<RematchItem[]> {
  const { results } = await db
    .prepare(
      `SELECT invite.game_id AS gameId, invite.pace, players.name AS opponent,
         invite.asked_at AS askedAt, invite.expires_at AS endsAt
       FROM rematch_invites invite JOIN players ON players.id = invite.asker_id
       WHERE invite.asked_id = ?1 AND invite.expires_at > ?2
       ORDER BY invite.asked_at DESC, invite.game_id`,
    )
    .bind(playerId, now)
    .all<RematchItem>();
  return results;
}
