import { SIDES } from '@fourfold/engine';
import type { GameEvent, GameResult, GameState, PlayerIndex } from '@fourfold/engine';

export type SeatSummary = {
  score: number;
  trees: number;
  guests: number;
  timeouts: number;
  turns: number;
};

export type Turns = [number, number];

// The turn that completes a game has no `turnEnded`; a conceded turn was not taken.
export function turnsAfter(turns: Turns, state: GameState, events: readonly GameEvent[]): Turns {
  const taken: Turns = [...turns];
  for (const event of events) {
    if (event.type === 'turnEnded') {
      taken[event.player] += 1;
    }
  }
  if (state.result?.reason === 'completed') {
    taken[state.current] += 1;
  }
  return taken;
}

export function summarize(
  { players }: GameState,
  { scores, winners, reason }: GameResult,
  turns: Turns,
): [SeatSummary, SeatSummary] {
  const of = (seat: PlayerIndex): SeatSummary => {
    const { forest } = players[seat];
    return {
      score: scores[seat]!,
      trees: forest.length,
      guests: forest.flatMap((tree) => SIDES.filter((side) => tree.guests[side])).length,
      timeouts: reason === 'timeout' && !winners.includes(seat) ? 1 : 0,
      turns: turns[seat],
    };
  };
  return [of(0), of(1)];
}
