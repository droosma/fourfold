import { createDeck, newGame } from './index';
import type { Card, FrostCard, GameState, PlayerIndex, PlayerState } from './index';

const deck = createDeck();

export const trees = deck.cards.filter((card) => card.type === 'tree');
export const guests = deck.cards.filter((card) => card.type === 'guests');
export const frostCards: readonly FrostCard[] = deck.frost;

export const ids = (cards: readonly (Card | FrostCard)[]) => cards.map((card) => card.id);

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

export function gameWith(
  changes: Partial<GameState> = {},
  players: Partial<Record<PlayerIndex, Partial<PlayerState>>> = {},
): GameState {
  const base = newGame('forest', 0);
  return deepFreeze<GameState>({
    ...base,
    pile: guests.slice(0, 10),
    floor: trees.slice(0, 4),
    ...changes,
    players: [
      { ...base.players[0], hand: guests.slice(20, 26), ...players[0] },
      { ...base.players[1], hand: guests.slice(30, 37), ...players[1] },
    ],
  });
}
