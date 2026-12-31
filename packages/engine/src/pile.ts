import type { GameEvent } from './actions';
import { FROST_CARDS } from './cards';
import type { Card } from './cards';
import { scoreSeat } from './scoring';
import type { GameResult, GameState, PlayerIndex } from './state';

export function scoresOf(state: GameState): number[] {
  const forests = state.players.map((player) => player.forest);
  return forests.map((_, seat) => scoreSeat(forests, seat).total);
}

function resultOf(state: GameState): GameResult {
  const scores = scoresOf(state);
  const best = Math.max(...scores);
  const winners = ([0, 1] as const).filter((player: PlayerIndex) => scores[player] === best);
  return { scores, winners, reason: 'completed' };
}

export function takeTop(state: GameState): {
  state: GameState;
  card: Card | null;
  events: GameEvent[];
} {
  const events: GameEvent[] = [];
  let { frost } = state;
  for (const [index, card] of state.pile.entries()) {
    const pile = state.pile.slice(index + 1);
    if (card.type !== 'frost') return { state: { ...state, pile, frost }, card, events };
    frost += 1;
    events.push({ type: 'frost', count: frost });
    if (frost === FROST_CARDS) {
      const result = resultOf(state);
      events.push({ type: 'gameEnded', result });
      return { state: { ...state, pile, frost, result }, card: null, events };
    }
  }
  return { state: { ...state, pile: [], frost }, card: null, events };
}
