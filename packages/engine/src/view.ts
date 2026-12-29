import type { GameEvent } from './actions';
import type { Card } from './cards';
import type { PlacedTree } from './forest';
import { scoreForest } from './scoring';
import type { ForestScore } from './scoring';
import type { GameResult, GameState, PlayerIndex } from './state';

export type OtherPlayer = {
  seat: PlayerIndex;
  handCount: number;
  forest: PlacedTree[];
  score: ForestScore;
};
export type PlayerView = {
  seat: PlayerIndex;
  current: PlayerIndex;
  turn: number;
  step: GameState['step'];
  hand: Card[];
  forest: PlacedTree[];
  score: ForestScore;
  canSwap: boolean;
  others: OtherPlayer[];
  floor: Card[];
  pileCount: number;
  frost: number;
  result: GameResult | null;
};

export function viewFor(state: GameState, seat: PlayerIndex): PlayerView {
  const forests = state.players.map((player) => player.forest);
  const scoreOf = (owner: PlayerIndex) =>
    scoreForest(
      forests[owner]!,
      forests.filter((_, other) => other !== owner),
    );
  const { hand, canSwap } = state.players[seat];
  return {
    seat,
    current: state.current,
    turn: state.turn,
    step: state.step,
    hand,
    forest: forests[seat]!,
    score: scoreOf(seat),
    canSwap,
    others: ([0, 1] as const)
      .filter((owner) => owner !== seat)
      .map((owner) => ({
        seat: owner,
        handCount: state.players[owner].hand.length,
        forest: forests[owner]!,
        score: scoreOf(owner),
      })),
    floor: state.floor,
    pileCount: state.pile.length,
    frost: state.frost,
    result: state.result,
  };
}

/** Hides the cards that `seat` may not see: what another player drew from the pile or laid face down. */
export function eventsFor(events: readonly GameEvent[], seat: PlayerIndex): GameEvent[] {
  return events.map((event) => {
    if (!('player' in event) || event.player === seat) return event;
    if (event.type === 'drew' && event.source === 'pile') return { ...event, card: null };
    if (event.type === 'gained' && Array.isArray(event.cards)) {
      return { ...event, cards: event.cards.length };
    }
    if (event.type === 'played' && event.as.type === 'bare') return { ...event, cardId: null };
    return event;
  });
}
