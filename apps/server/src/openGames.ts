import type { OpenGameItem, Pace } from '@fourfold/protocol';

import { IDLE_GAME_MS, RELAXED_IDLE_GAME_MS, RELAXED_LINK_MS, SEARCH_TTL_MS } from './clock.js';

export const MAX_OPEN_GAMES = 5;

export const RENEW_AFTER_MS = 60 * 60 * 1000;

export const openGameCutoffs = (now: number) =>
  [now - IDLE_GAME_MS - RENEW_AFTER_MS, now - RELAXED_IDLE_GAME_MS - RENEW_AFTER_MS] as const;

export const NO_OPEN_GAME = `NOT EXISTS (SELECT 1 FROM open_games
  WHERE player_id = ?1 AND COALESCE(moved_at, opened_at) >= IIF(pace = 'relaxed', ?3, ?2))`;

export const openGameCountSql = ({
  player,
  live,
  relaxed,
  search,
  replaces = 'NULL',
}: Record<'player' | 'live' | 'relaxed' | 'search', string> & { replaces?: string }) =>
  `((SELECT COUNT(*) FROM open_games
     WHERE player_id = ${player}
       AND game_id IS NOT ${replaces}
       AND COALESCE(moved_at, opened_at) >= IIF(pace = 'relaxed', ${relaxed}, ${live}))
    + (SELECT COUNT(*) FROM searches WHERE player_id = ${player} AND asked_at > ${search}))`;

export async function countOpenGames(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT ${openGameCountSql({ player: '?1', live: '?2', relaxed: '?3', search: '?4' })} AS games`,
    )
    .bind(playerId, ...openGameCutoffs(now), now - SEARCH_TTL_MS)
    .first<{ games: number }>();
  return row!.games;
}

export async function claimMatch(
  db: D1Database,
  gameId: string,
  [first, second]: readonly [string, string],
  now: number,
): Promise<boolean> {
  const free = (player: string) =>
    `${openGameCountSql({ player, live: '?5', relaxed: '?6', search: '?7' })} < ?8`;
  const { meta } = await db
    .prepare(
      `INSERT INTO open_games (game_id, player_id, opened_at, pace)
       SELECT ?1, seat.player_id, ?4, 'live'
       FROM (SELECT ?2 AS player_id UNION ALL SELECT ?3) AS seat
       WHERE ${free('?2')} AND ${free('?3')}`,
    )
    .bind(gameId, first, second, now, ...openGameCutoffs(now), now - SEARCH_TTL_MS, MAX_OPEN_GAMES)
    .run();
  return meta.changes > 0;
}

export async function claimOpenGame(
  db: D1Database,
  gameId: string,
  playerId: string,
  now: number,
  pace: Pace,
  replaces: string | null = null,
): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `INSERT OR IGNORE INTO open_games (game_id, player_id, opened_at, pace)
       SELECT ?1, ?2, ?3, ?4
       WHERE ${openGameCountSql({ player: '?2', live: '?5', relaxed: '?6', search: '?9', replaces: '?8' })} < ?7`,
    )
    .bind(
      gameId,
      playerId,
      now,
      pace,
      ...openGameCutoffs(now),
      MAX_OPEN_GAMES,
      replaces,
      now - SEARCH_TTL_MS,
    )
    .run();
  if (meta.changes > 0) {
    return true;
  }
  const there = await db
    .prepare('SELECT 1 FROM open_games WHERE game_id = ? AND player_id = ?')
    .bind(gameId, playerId)
    .first();
  return there !== null;
}

export async function followOpenGame(
  db: D1Database,
  gameId: string,
  { movedAt, turnOf, endsAt }: { movedAt: number; turnOf: string; endsAt: number | null },
): Promise<void> {
  await db
    .prepare(
      `UPDATE open_games SET moved_at = ?2, turn = (player_id = ?3), ends_at = ?4
       WHERE game_id = ?1 AND (moved_at IS NULL OR moved_at <= ?2)`,
    )
    .bind(gameId, movedAt, turnOf, endsAt)
    .run();
}

export async function removeOpenGame(db: D1Database, gameId: string): Promise<void> {
  await db.prepare('DELETE FROM open_games WHERE game_id = ?').bind(gameId).run();
}

export async function listOpenGames(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<OpenGameItem[]> {
  const { results } = await db
    .prepare(
      `SELECT mine.game_id AS gameId, mine.pace, mine.opened_at AS openedAt, players.name AS opponent,
         mine.turn, mine.ends_at AS endsAt, invited.name AS invited,
         mine.moved_at IS NULL AND theirs.player_id IS NULL AS waits
       FROM open_games mine
       LEFT JOIN open_games theirs
         ON theirs.game_id = mine.game_id AND theirs.player_id != mine.player_id
       LEFT JOIN players ON players.id = theirs.player_id
       LEFT JOIN game_invites invite
         ON invite.game_id = mine.game_id AND invite.asker_id = mine.player_id
       LEFT JOIN players invited ON invited.id = invite.asked_id
       WHERE mine.player_id = ?1
         AND COALESCE(mine.moved_at, mine.opened_at) >= IIF(mine.pace = 'relaxed', ?3, ?2)
       ORDER BY mine.opened_at DESC, mine.game_id`,
    )
    .bind(playerId, ...openGameCutoffs(now))
    .all<{
      gameId: string;
      pace: Pace;
      openedAt: number;
      opponent: string | null;
      turn: number | null;
      endsAt: number | null;
      waits: number;
      invited: string | null;
    }>();
  return results.map(({ turn, waits, invited, ...item }) => ({
    ...item,
    yourTurn: turn === 1,
    ...(waits === 1 && item.pace === 'relaxed' && { endsAt: item.openedAt + RELAXED_LINK_MS }),
    ...(waits === 1 && { waits: 'link' as const }),
    ...(waits === 1 && invited !== null && { invited }),
  }));
}
