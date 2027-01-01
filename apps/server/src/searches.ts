import type { SearchItem } from '@fourfold/protocol';

import { blockedPairSql } from './blocks.js';
import { SEARCH_TTL_MS } from './clock.js';
import { MAX_OPEN_GAMES, openGameCountSql, openGameCutoffs } from './openGames.js';

export const STRUCK_WAIT_MS = 24 * 60 * 60 * 1000;

const STRIKES = 3;
const STRIKE_GAMES = 20;

export type Waiting = { playerId: string; askedAt: number; struck: number };

export type Match = [Waiting, Waiting];

export async function isStruck(db: D1Database, playerId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS strikes FROM (
         SELECT json_extract(summary, '$.timeouts') AS timeouts FROM game_players
         WHERE player_id = ? ORDER BY ended_at DESC, game_id DESC LIMIT ?
       ) WHERE timeouts > 0`,
    )
    .bind(playerId, STRIKE_GAMES)
    .first<{ strikes: number }>();
  return row!.strikes >= STRIKES;
}

function matching(
  db: D1Database,
  playerId: string,
  gameId: string,
  now: number,
): D1PreparedStatement[] {
  return [
    db
      .prepare(
        `UPDATE searches SET game_id = ?1 WHERE player_id = (
           SELECT other.player_id FROM searches mine
           JOIN searches other ON other.player_id != mine.player_id
           JOIN players me ON me.id = mine.player_id
           JOIN players them ON them.id = other.player_id
           WHERE mine.player_id = ?2 AND mine.asked_at > ?3 AND other.asked_at > ?3
             AND NOT ${blockedPairSql('mine.player_id', 'other.player_id')}
             AND (mine.struck = other.struck
               OR iif(mine.struck, mine.asked_at, other.asked_at) <= ?4)
           ORDER BY
             (other.player_id IS me.last_stranger_id OR mine.player_id IS them.last_stranger_id),
             other.struck != mine.struck, other.asked_at, other.rowid
           LIMIT 1)`,
      )
      .bind(gameId, playerId, now - SEARCH_TTL_MS, now - STRUCK_WAIT_MS),
    db
      .prepare(
        `UPDATE searches SET game_id = ?1
         WHERE player_id = ?2 AND EXISTS (SELECT 1 FROM searches WHERE game_id = ?1)`,
      )
      .bind(gameId, playerId),
    db
      .prepare(
        `INSERT INTO open_games (game_id, player_id, opened_at, pace)
         SELECT game_id, player_id, ?2, 'relaxed' FROM searches WHERE game_id = ?1`,
      )
      .bind(gameId, now),
    db
      .prepare(
        `DELETE FROM searches WHERE game_id = ?
         RETURNING player_id AS playerId, asked_at AS askedAt, struck`,
      )
      .bind(gameId),
  ];
}

function matchOf(taken: Waiting[]): Match | null {
  const [first, second] = [...taken].sort((a, b) => a.askedAt - b.askedAt);
  return first && second ? [first, second] : null;
}

export async function matchWaiting(
  db: D1Database,
  playerId: string,
  gameId: string,
  now: number,
): Promise<Match | null> {
  const results = await db.batch<Waiting>(matching(db, playerId, gameId, now));
  return matchOf(results.at(-1)!.results);
}

export async function startSearch(
  db: D1Database,
  playerId: string,
  { struck, gameId }: { struck: boolean; gameId: string },
  now: number,
): Promise<{ matched: Match } | { waiting: Waiting } | 'too-many-games'> {
  const results = await db.batch<Waiting>([
    db.prepare('DELETE FROM searches WHERE asked_at <= ?').bind(now - SEARCH_TTL_MS),
    db
      .prepare(
        `INSERT OR IGNORE INTO searches (player_id, asked_at, struck)
         SELECT ?1, ?2, ?3
         WHERE ${openGameCountSql({ player: '?1', live: '?4', relaxed: '?5', search: '?6' })} < ?7`,
      )
      .bind(
        playerId,
        now,
        struck ? 1 : 0,
        ...openGameCutoffs(now),
        now - SEARCH_TTL_MS,
        MAX_OPEN_GAMES,
      ),
    ...matching(db, playerId, gameId, now),
    db
      .prepare(
        `SELECT player_id AS playerId, asked_at AS askedAt, struck FROM searches
         WHERE player_id = ?`,
      )
      .bind(playerId),
  ]);
  const matched = matchOf(results.at(-2)!.results);
  if (matched) return { matched };
  const waiting = results.at(-1)!.results[0];
  return waiting ? { waiting } : 'too-many-games';
}

export async function matchOfGame(db: D1Database, gameId: string): Promise<Waiting[]> {
  const { results } = await db
    .prepare('SELECT player_id AS playerId, opened_at AS askedAt FROM open_games WHERE game_id = ?')
    .bind(gameId)
    .all<Omit<Waiting, 'struck'>>();
  return Promise.all(
    results.map(async (row) => ({ ...row, struck: Number(await isStruck(db, row.playerId)) })),
  );
}

export async function undoMatch(db: D1Database, gameId: string, match: Waiting[]): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM open_games WHERE game_id = ?').bind(gameId),
    ...match.map(({ playerId, askedAt, struck }) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO searches (player_id, asked_at, struck)
           SELECT id, ?2, ?3 FROM players WHERE id = ?1`,
        )
        .bind(playerId, askedAt, struck),
    ),
  ]);
}

export async function rememberStrangers(db: D1Database, a: string, b: string): Promise<void> {
  await db
    .prepare('UPDATE players SET last_stranger_id = iif(id = ?1, ?2, ?1) WHERE id IN (?1, ?2)')
    .bind(a, b)
    .run();
}

export async function stopSearch(db: D1Database, playerId: string, now: number): Promise<boolean> {
  const { meta } = await db
    .prepare('DELETE FROM searches WHERE player_id = ? AND asked_at > ?')
    .bind(playerId, now - SEARCH_TTL_MS)
    .run();
  return meta.changes > 0;
}

export async function listSearches(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<SearchItem[]> {
  const { results } = await db
    .prepare(
      `SELECT asked_at + ?1 AS endsAt FROM searches WHERE player_id = ?2 AND asked_at > ?3 - ?1`,
    )
    .bind(SEARCH_TTL_MS, playerId, now)
    .all<SearchItem>();
  return results;
}

export async function waitingPlayers(db: D1Database, now: number): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT player_id AS playerId FROM searches WHERE asked_at > ? ORDER BY asked_at, rowid`,
    )
    .bind(now - SEARCH_TTL_MS)
    .all<{ playerId: string }>();
  return results.map((row) => row.playerId);
}

export async function nextOpening(db: D1Database, now: number): Promise<number | null> {
  const row = await db
    .prepare('SELECT MIN(asked_at) AS at FROM searches WHERE struck = 1 AND asked_at > ?')
    .bind(now - STRUCK_WAIT_MS)
    .first<{ at: number | null }>();
  return row!.at === null ? null : row!.at + STRUCK_WAIT_MS;
}
