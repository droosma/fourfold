import type { GameEvent } from './actions';
import type { Card, CardId } from './cards';
import { applyEffects } from './effects';
import type { EffectEvent } from './effects';
import type { PlacedTree } from './forest';
import { takeTop } from './pile';
import { err, ok } from './result';
import type { Result } from './result';
import { GUESTS, TREES } from './species';
import { withPlayer } from './state';
import type { GameState, PlayerIndex } from './state';

export type PlayAction = {
  type: 'play';
  cardId: CardId;
  as: { type: 'tree' } | { type: 'bare' } | { type: 'guest'; half: 0 | 1; treeId: CardId };
  pay: CardId[];
  /** Parts that the player does not want. */
  skip?: ('effect' | 'lasting' | 'bonus')[];
};
export type PlayError =
  'unknown-card' | 'unknown-tree' | 'side-taken' | 'wrong-payment' | 'wrong-card-type';
export type PlayEvent =
  | EffectEvent
  | {
      type: 'played';
      player: PlayerIndex;
      /** null: a card that another player laid face down. */
      cardId: CardId | null;
      as: PlayAction['as'];
      paid: CardId[];
    }
  | { type: 'turnedUp'; card: Card }
  | { type: 'floorCleared'; count: number };

type Placement = { forest: PlacedTree[]; price: number };

const FLOOR_LIMIT = 10;

function place(
  player: PlayerIndex,
  forest: PlacedTree[],
  card: Card,
  as: PlayAction['as'],
): Result<Placement, PlayError> {
  const cardId = card.id;
  if (as.type === 'bare') {
    // The tree id is public, so it must not tell which card lies face down.
    const tree: PlacedTree = {
      cardId: `bare-${player}-${forest.length}`,
      kind: 'bare',
      guests: {},
    };
    return ok({ forest: [...forest, tree], price: 0 });
  }
  if (as.type === 'tree') {
    if (card.type !== 'tree') return err('wrong-card-type');
    const tree: PlacedTree = { cardId, kind: card.kind, guests: {} };
    return ok({ forest: [...forest, tree], price: TREES[card.kind].price });
  }
  if (card.type !== 'guests') return err('wrong-card-type');
  const host = forest.find((tree) => tree.cardId === as.treeId);
  if (!host) return err('unknown-tree');
  const { kind, side } = card.halves[as.half];
  if (host.guests[side]) return err('side-taken');
  const grown: PlacedTree = { ...host, guests: { ...host.guests, [side]: { cardId, kind } } };
  return ok({
    forest: forest.map((tree) => (tree === host ? grown : tree)),
    price: GUESTS[kind].price,
  });
}

export function play(
  state: GameState,
  player: PlayerIndex,
  { cardId, as, pay, skip = [] }: PlayAction,
): Result<{ state: GameState; events: GameEvent[]; anotherTurn: boolean }, PlayError> {
  const { hand, forest } = state.players[player];
  const card = hand.find((held) => held.id === cardId);
  if (!card) return err('unknown-card');
  const placed = place(player, forest, card, as);
  if (!placed.ok) return placed;

  const paid = hand.filter((held) => held !== card && pay.includes(held.id));
  const { price } = placed.value;
  if (pay.length !== price || paid.length !== price) return err('wrong-payment');

  let next = withPlayer(state, player, {
    hand: hand.filter((held) => held !== card && !paid.includes(held)),
    forest: placed.value.forest,
    canSwap: false,
  });
  next = { ...next, floor: [...next.floor, ...paid] };
  const events: GameEvent[] = [{ type: 'played', player, cardId, as, paid: pay }];

  if (as.type === 'tree') {
    const taken = takeTop(next);
    next = taken.state;
    events.push(...taken.events);
    if (taken.card) {
      next = { ...next, floor: [...next.floor, taken.card] };
      events.push({ type: 'turnedUp', card: taken.card });
    }
    if (next.result) return ok({ state: next, events, anotherTurn: false });
  }

  const applied = applyEffects(next, player, { card, as }, paid, skip);
  next = applied.state;
  events.push(...applied.events);
  const { anotherTurn } = applied;
  if (next.result) return ok({ state: next, events, anotherTurn });

  if (next.floor.length >= FLOOR_LIMIT) {
    events.push({ type: 'floorCleared', count: next.floor.length });
    next = { ...next, floor: [] };
  }
  return ok({ state: next, events, anotherTurn });
}
