import type { EndReason, PlayerIndex } from '@fourfold/engine';
import type { Pace } from '@fourfold/protocol';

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
