import type { InviteItem, Pace } from '@fourfold/protocol';

export type GameInvite = {
  gameId: string;
  askerId: string;
  askedId: string;
  pace: Pace;
  askedAt: number;
  expiresAt: number;
};

const samePair = `min(asker_id, asked_id) = min(?1, ?2) AND max(asker_id, asked_id) = max(?1, ?2)`;

export async function gameInviteOfPair(
  db: D1Database,
  a: string,
  b: string,
): Promise<string | null> {
  const row = await db
    .prepare(`SELECT game_id AS gameId FROM game_invites WHERE ${samePair}`)
    .bind(a, b)
    .first<{ gameId: string }>();
  return row && row.gameId;
}

export async function addGameInvite(
  db: D1Database,
  { gameId, askerId, askedId, pace, askedAt, expiresAt }: GameInvite,
): Promise<string | null> {
  const [, added, open] = await db.batch<{ gameId: string }>([
    db.prepare('DELETE FROM game_invites WHERE expires_at <= ?').bind(askedAt),
    db
      .prepare(
        `INSERT INTO game_invites (game_id, asker_id, asked_id, pace, asked_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      )
      .bind(gameId, askerId, askedId, pace, askedAt, expiresAt),
    db
      .prepare(`SELECT game_id AS gameId FROM game_invites WHERE ${samePair}`)
      .bind(askerId, askedId),
  ]);
  return added!.meta.changes > 0 ? null : open!.results[0]!.gameId;
}

export async function removeGameInvite(db: D1Database, gameId: string): Promise<void> {
  await db.prepare('DELETE FROM game_invites WHERE game_id = ?').bind(gameId).run();
}

export async function listInvitedGameIds(db: D1Database, playerId: string): Promise<string[]> {
  const { results } = await db
    .prepare('SELECT game_id AS gameId FROM game_invites WHERE asked_id = ?')
    .bind(playerId)
    .all<{ gameId: string }>();
  return results.map((row) => row.gameId);
}

export async function listInviteItems(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<InviteItem[]> {
  const { results } = await db
    .prepare(
      `SELECT invite.game_id AS gameId, invite.pace, players.name AS opponent,
         invite.asked_at AS askedAt, invite.expires_at AS endsAt
       FROM game_invites invite JOIN players ON players.id = invite.asker_id
       WHERE invite.asked_id = ?1 AND invite.expires_at > ?2
         AND NOT EXISTS (
           SELECT 1 FROM open_games WHERE game_id = invite.game_id AND player_id = ?1
         )
       ORDER BY invite.asked_at DESC, invite.game_id`,
    )
    .bind(playerId, now)
    .all<InviteItem>();
  return results;
}
