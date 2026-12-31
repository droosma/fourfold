import type { Pace, RematchItem } from '@fourfold/protocol';

import { hasBlockedSql } from './blocks.js';
import { KEEP_FINISHED_MS, RELAXED_REMATCH_TTL_MS } from './clock.js';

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

const RECENT_ROOMS = 20;

export async function roomsWithVote(
  db: D1Database,
  voterId: string,
  otherId: string,
  now: number,
): Promise<string[]> {
  const [asked, finished] = await db.batch<{ gameId: string }>([
    db
      .prepare(
        'SELECT game_id AS gameId FROM rematch_invites WHERE asker_id = ?1 AND asked_id = ?2',
      )
      .bind(voterId, otherId),
    db
      .prepare(
        `SELECT mine.game_id AS gameId FROM game_players mine
         JOIN game_players theirs ON theirs.game_id = mine.game_id AND theirs.seat != mine.seat
         WHERE mine.player_id = ?1 AND theirs.player_id = ?2 AND mine.ended_at > ?3
         ORDER BY mine.ended_at DESC LIMIT ?4`,
      )
      .bind(voterId, otherId, now - KEEP_FINISHED_MS - RELAXED_REMATCH_TTL_MS, RECENT_ROOMS),
  ]);
  return [...asked!.results, ...finished!.results].map(({ gameId }) => gameId);
}
