import { GUESTS, TREES } from '@fourfold/engine';
import type { Card, GuestKind, Side, TreeKind } from '@fourfold/engine';

export const TREE_TEXT: Record<TreeKind | 'bare', { name: string; points: string }> = {
  pine: { name: 'Scots pine', points: '1 point for each plant in your forest' },
  alder: { name: 'Alder', points: '2 points' },
  rowan: { name: 'Rowan', points: '2 points, and 1 for each bird in your forest' },
  hornbeam: { name: 'Hornbeam', points: '7 points' },
  aspen: { name: 'Aspen', points: '1 point for each different group among its guests' },
  yew: { name: 'Yew', points: '9 points when all four sides are taken' },
  bare: { name: 'Bare tree', points: 'No points. Four free sides' },
};

export const GUEST_TEXT: Record<GuestKind, { name: string; points: string }> = {
  nuthatch: { name: 'Nuthatch', points: '1 point for each kind of tree in your forest' },
  siskin: { name: 'Siskin', points: '1 point, or 4 when you have 3 or more siskins' },
  raven: { name: 'Raven', points: '1 point, or 7 when you have a large animal' },
  stork: { name: 'Black stork', points: '1 point, and 2 for each cold-blooded animal' },
  mistletoe: { name: 'Mistletoe', points: '1 point for each guest on this tree' },
  newt: { name: 'Alpine newt', points: '2 points, or 5 with a plant on the same tree' },
  slowworm: { name: 'Slow worm', points: '2 points, and 1 for each insect' },
  anemone: { name: 'Wood anemone', points: '1 point for each plant, at most 4' },
  morel: { name: 'Morel', points: '1 point' },
  beetle: { name: 'Ground beetle', points: '1 point, and 2 for each large animal' },
  elk: { name: 'Elk', points: '7 points, or 11 on an aspen' },
  bison: { name: 'Bison', points: '1 point for each tree in your forest, at most 8' },
  wildcat: {
    name: 'Wildcat',
    points: '1 point, 1 for each bird, and 3 with a bird on the same tree',
  },
  weasel: { name: 'Weasel', points: '2 points' },
  ivy: { name: 'Ivy', points: '6 points when all four sides of the tree are taken' },
  hawkmoth: {
    name: 'Hawk-moth',
    points: '2 points, or 5 when you have more hawk-moths than the other player',
  },
};

export const SIDE_TEXT: Record<Side, string> = {
  above: 'above',
  below: 'below',
  left: 'on the left',
  right: 'on the right',
};

const isTree = (kind: TreeKind | GuestKind): kind is TreeKind => Object.hasOwn(TREES, kind);

const speciesOf = (kind: TreeKind | GuestKind) => (isTree(kind) ? TREES[kind] : GUESTS[kind]);

export const pointsText = (points: number) => (points === 1 ? '1 point' : `${points} points`);

export const cardCount = (count: number) => (count === 1 ? '1 card' : `${count} cards`);

export function effectText(kind: TreeKind | GuestKind): string | null {
  if (kind === 'morel') {
    return 'From your next turn: get 1 card each time you play a card with a price of 2 or more';
  }
  const { draw } = speciesOf(kind);
  return draw > 0 ? `Get ${cardCount(draw)}` : null;
}

export function bonusText(kind: TreeKind | GuestKind): string | null {
  const { bonus } = speciesOf(kind);
  if (!bonus) return null;
  return bonus.type === 'turn' ? 'Match: another turn' : `Match: get ${cardCount(bonus.count)}`;
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export function cardLabel(card: Card): string {
  if (card.type === 'tree') {
    return `${TREE_TEXT[card.kind].name}, price ${TREES[card.kind].price}`;
  }
  const [first, second] = card.halves;
  return (
    `${GUEST_TEXT[first.kind].name} ${SIDE_TEXT[first.side]} or ` +
    `${lowerFirst(GUEST_TEXT[second.kind].name)} ${SIDE_TEXT[second.side]}, ` +
    `prices ${GUESTS[first.kind].price}, ${GUESTS[second.kind].price}`
  );
}
