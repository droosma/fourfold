import type { EndReason, PlayerIndex } from '@fourfold/engine';
import type { FinishedGameItem, Pace, PlayerStats } from '@fourfold/protocol';

import type { StatsCounts, StatsTotal } from './stats.js';
import type { Room, StoredGame } from './storage.js';
import { type SeatSummary, summarize } from './summary.js';

export type FinishedGame = {
  gameId: string;
  pace: Pace;
  startedAt: number;
  endedAt: number;
  starter: PlayerIndex;
  endReason: EndReason;
  winners: PlayerIndex[];
  playerIds: [string | null, string | null];
  summaries: [SeatSummary, SeatSummary];
};

const LISTED_GAMES = 50;

export function finishedGame(
  { gameId, pace, seats }: Room,
  { state, startedAt, movedAt, turns }: StoredGame,
): FinishedGame | null {
  const { result } = state;
  return (
    result && {
      gameId,
      pace,
      startedAt,
      endedAt: movedAt,
      starter: state.starter,
      endReason: result.reason,
      winners: result.winners,
      playerIds: [seats[0].playerId, seats[1].playerId],
      summaries: summarize(state, result, turns),
    }
  );
}

const outcomeOf = (winners: PlayerIndex[], seat: PlayerIndex) =>
  winners.includes(seat) ? (winners.length > 1 ? 'draw' : 'won') : 'lost';

// Not `INSERT OR IGNORE`, which would also drop a row that lacks a value.
export async function saveGame(db: D1Database, game: FinishedGame): Promise<void> {
  const insertPlayer = db.prepare(
    `INSERT INTO game_players (game_id, seat, player_id, ended_at, outcome, summary)
     VALUES (?, ?, (SELECT id FROM players WHERE id = ?), ?, ?, ?)
     ON CONFLICT DO NOTHING`,
  );
  await db.batch([
    db
      .prepare(
        `INSERT INTO games (id, pace, started_at, ended_at, starter, end_reason)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
      )
      .bind(game.gameId, game.pace, game.startedAt, game.endedAt, game.starter, game.endReason),
    ...([0, 1] as const).map((seat) =>
      insertPlayer.bind(
        game.gameId,
        seat,
        game.playerIds[seat],
        game.endedAt,
        outcomeOf(game.winners, seat),
        JSON.stringify(game.summaries[seat]),
      ),
    ),
  ]);
}

export async function savedOpponent(
  db: D1Database,
  gameId: string,
  playerId: string,
): Promise<string | null | undefined> {
  const row = await db
    .prepare(
      `SELECT theirs.player_id AS id FROM game_players mine
       JOIN game_players theirs ON theirs.game_id = mine.game_id AND theirs.seat != mine.seat
       WHERE mine.game_id = ?1 AND mine.player_id = ?2`,
    )
    .bind(gameId, playerId)
    .first<{ id: string | null }>();
  return row ? row.id : undefined;
}

export async function readStatsCounts(db: D1Database, playerId: string): Promise<StatsCounts> {
  const statements = [
    `SELECT outcome, COUNT(*) AS games,
       SUM(json_extract(summary, '$.score')) AS score,
       MAX(json_extract(summary, '$.score')) AS bestScore,
       SUM(json_extract(summary, '$.timeouts')) AS timeouts
     FROM game_players WHERE player_id = ?1
     GROUP BY outcome`,
    `WITH mine AS (
       SELECT outcome, row_number() OVER (ORDER BY ended_at DESC, game_id DESC) AS place
       FROM game_players WHERE player_id = ?1
     )
     SELECT latest.outcome, COALESCE(
         (SELECT MIN(place) FROM mine WHERE outcome != latest.outcome),
         (SELECT COUNT(*) + 1 FROM mine)
       ) - 1 AS length
     FROM mine latest WHERE latest.place = 1 AND latest.outcome != 'draw'`,
  ];
  const [totals, streak] = await db.batch(statements.map((sql) => db.prepare(sql).bind(playerId)));
  return {
    totals: totals!.results as StatsTotal[],
    streak: (streak!.results[0] as PlayerStats['streak'] | undefined) ?? null,
  };
}

export async function listFinishedGames(
  db: D1Database,
  playerId: string,
): Promise<FinishedGameItem[]> {
  const { results } = await db
    .prepare(
      `SELECT mine.game_id AS gameId, mine.ended_at AS endedAt, games.pace,
         players.name AS opponent, mine.outcome, games.end_reason AS reason,
         json_extract(mine.summary, '$.score') AS ownScore,
         json_extract(theirs.summary, '$.score') AS theirScore
       FROM game_players mine
       JOIN games ON games.id = mine.game_id
       JOIN game_players theirs ON theirs.game_id = mine.game_id AND theirs.seat != mine.seat
       LEFT JOIN players ON players.id = theirs.player_id
       WHERE mine.player_id = ?1
       ORDER BY mine.ended_at DESC, mine.game_id DESC LIMIT ?2`,
    )
    .bind(playerId, LISTED_GAMES)
    .all<Omit<FinishedGameItem, 'scores'> & { ownScore: number; theirScore: number }>();
  return results.map(({ ownScore, theirScore, ...item }) => ({
    ...item,
    scores: [ownScore, theirScore],
  }));
}
