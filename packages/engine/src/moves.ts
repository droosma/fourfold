import { colorsOf } from './cards';
import type { Card, CardId } from './cards';
import type { PlayAction } from './play';
import { GUESTS, TREES } from './species';
import type { Color, GuestSpecies, Side, TreeSpecies } from './species';
import { HAND_LIMIT } from './state';
import type { PlayerView } from './view';

function colorOf(card: Card, as: PlayAction['as']): Color | null {
  if (as.type === 'tree' && card.type === 'tree') return card.kind;
  if (as.type === 'guest' && card.type === 'guests') return card.halves[as.half].color;
  return null;
}

/** null for a bare tree, and when the card cannot be played in this way. */
export function speciesOf(card: Card, as: PlayAction['as']): TreeSpecies | GuestSpecies | null {
  if (as.type === 'tree' && card.type === 'tree') return TREES[card.kind];
  if (as.type === 'guest' && card.type === 'guests') return GUESTS[card.halves[as.half].kind];
  return null;
}

/** Infinity when the card cannot be played in this way. */
export function priceOf(card: Card, as: PlayAction['as']): number {
  if (as.type === 'bare') return 0;
  return speciesOf(card, as)?.price ?? Infinity;
}

export function openTrees(view: PlayerView, side: Side): CardId[] {
  return view.forest.filter((tree) => !tree.guests[side]).map((tree) => tree.cardId);
}

export function canDraw(view: PlayerView): boolean {
  return !view.result && view.current === view.seat && view.hand.length < HAND_LIMIT;
}

export function canAfford(view: PlayerView, card: Card, as: PlayAction['as']): boolean {
  return view.hand.filter((held) => held.id !== card.id).length >= priceOf(card, as);
}

export function isMatch(card: Card, as: PlayAction['as'], paid: readonly Card[]): boolean {
  const color = colorOf(card, as);
  return (
    color !== null && paid.length > 0 && paid.every((other) => colorsOf(other).includes(color))
  );
}
