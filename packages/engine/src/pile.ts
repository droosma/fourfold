import type { GameEvent } from './actions';
import type { Card } from './cards';
import { scoreForest } from './scoring';
import type { GameResult, GameState, PlayerIndex } from './state';

const LAST_FROST = 3;

function resultOf(state: GameState): GameResult {
  const forests = state.players.map((player) => player.forest);
  const scores = forests.map(
    (forest) =>
      scoreForest(
        forest,
        forests.filter((other) => other !== forest),
      ).total,
  );
  const best = Math.max(...scores);
  const winners = ([0, 1] as const).filter((player: PlayerIndex) => scores[player] === best);
  return { scores, winners };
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
    if (frost === LAST_FROST) {
      const result = resultOf(state);
      events.push({ type: 'gameEnded', result });
      return { state: { ...state, pile, frost, result }, card: null, events };
    }
  }
  return { state: { ...state, pile: [], frost }, card: null, events };
}
