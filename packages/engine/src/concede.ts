import type { GameEvent } from './actions';
import { scoresOf } from './pile';
import { err, ok } from './result';
import type { Result } from './result';
import type { EndReason, GameResult, GameState, PlayerIndex } from './state';

export function concede(
  state: GameState,
  loser: PlayerIndex,
  reason: Exclude<EndReason, 'completed'>,
): Result<{ state: GameState; events: GameEvent[] }, 'game-over'> {
  if (state.result) return err('game-over');
  const winner: PlayerIndex = loser === 0 ? 1 : 0;
  const result: GameResult = { scores: scoresOf(state), winners: [winner], reason };
  return ok({ state: { ...state, result }, events: [{ type: 'gameEnded', result }] });
}
