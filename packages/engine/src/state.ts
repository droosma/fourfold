import { createDeck } from './cards';
import type { Card, FrostCard } from './cards';
import type { PlacedTree } from './forest';
import { createRng, randomInt, shuffle } from './rng';
import type { Rng } from './rng';

export type PlayerIndex = 0 | 1;
export type PlayerState = { hand: Card[]; forest: PlacedTree[]; canSwap: boolean };
export type EndReason = 'completed' | 'resign' | 'timeout';
export type GameResult = { scores: number[]; winners: PlayerIndex[]; reason: EndReason };
export type GameState = {
  seed: string;
  starter: PlayerIndex;
  current: PlayerIndex;
  turn: number;
  step: 'act' | 'second-draw';
  pile: (Card | FrostCard)[];
  floor: Card[];
  frost: number;
  players: [PlayerState, PlayerState];
  result: GameResult | null;
};

export function withPlayer(state: GameState, player: PlayerIndex, next: PlayerState): GameState {
  const [first, second] = state.players;
  return { ...state, players: player === 0 ? [next, second] : [first, next] };
}

export const HAND_LIMIT = 10;
export const FLOOR_LIMIT = 10;

const STARTER_HAND = 6;
const OTHER_HAND = 7;

function addFrost(cards: Card[], frost: FrostCard[], rng: Rng): (Card | FrostCard)[] {
  const [first, ...others] = frost;
  const upper = cards.slice(0, cards.length - Math.ceil(cards.length / 3));
  const lowest: (Card | FrostCard)[] = cards.slice(upper.length);
  for (const card of others) lowest.splice(randomInt(rng, lowest.length + 1), 0, card);
  return [...upper, ...(first ? [first] : []), ...lowest];
}

function newPlayer(hand: Card[]): PlayerState {
  return { hand, forest: [], canSwap: !hand.some((card) => card.type === 'tree') };
}

export function newGame(seed: string, starter: PlayerIndex): GameState {
  const rng = createRng(seed);
  const deck = createDeck();
  const cards = shuffle(deck.cards, rng);
  const sizes =
    starter === 0 ? ([STARTER_HAND, OTHER_HAND] as const) : ([OTHER_HAND, STARTER_HAND] as const);
  return {
    seed,
    starter,
    current: starter,
    turn: 1,
    step: 'act',
    pile: addFrost(cards.slice(STARTER_HAND + OTHER_HAND), deck.frost, rng),
    floor: [],
    frost: 0,
    players: [
      newPlayer(cards.slice(0, sizes[0])),
      newPlayer(cards.slice(sizes[0], STARTER_HAND + OTHER_HAND)),
    ],
    result: null,
  };
}
