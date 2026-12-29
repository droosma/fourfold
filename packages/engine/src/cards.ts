import type { Color, GuestKind, Side, TreeKind } from './species';

export type CardId = string;
export type TreeCard = { id: CardId; type: 'tree'; kind: TreeKind };
export type GuestHalf = { kind: GuestKind; side: Side; color: Color };
export type GuestCard = { id: CardId; type: 'guests'; halves: readonly [GuestHalf, GuestHalf] };
export type FrostCard = { id: CardId; type: 'frost' };
export type Card = TreeCard | GuestCard;

const COLORS: readonly Color[] = ['pine', 'alder', 'rowan', 'hornbeam', 'aspen', 'yew'];
const ABOVE: readonly GuestKind[] = ['nuthatch', 'siskin', 'raven', 'stork', 'mistletoe'];
const BELOW: readonly GuestKind[] = ['newt', 'slowworm', 'anemone', 'morel', 'beetle'];
const BESIDE: readonly GuestKind[] = ['elk', 'bison', 'wildcat', 'weasel', 'ivy', 'hawkmoth'];
const TREES_PER_KIND = 5;
const PARTNERS_PER_SIDE_GUEST = 4;
const FROST_CARDS = 3;

type Pair = readonly [readonly [GuestKind, Side], readonly [GuestKind, Side]];

const numbers = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

const colorAt = (index: number) => COLORS[index % COLORS.length] as Color;

function guestPairs(): Pair[] {
  const upright = ABOVE.flatMap((top) =>
    BELOW.map((bottom): Pair => [
      [top, 'above'],
      [bottom, 'below'],
    ]),
  );
  const sideways = BESIDE.flatMap((left, i) =>
    numbers(PARTNERS_PER_SIDE_GUEST).map((step): Pair => [
      [left, 'left'],
      [BESIDE[(i + step) % BESIDE.length] as GuestKind, 'right'],
    ]),
  );
  return [...upright, ...sideways];
}

function guestCard([[first, firstSide], [second, secondSide]]: Pair, index: number): GuestCard {
  const secondColorStep = 1 + (index % (COLORS.length - 1));
  return {
    id: `guests-${first}-${second}`,
    type: 'guests',
    halves: [
      { kind: first, side: firstSide, color: colorAt(index) },
      { kind: second, side: secondSide, color: colorAt(index + secondColorStep) },
    ],
  };
}

export function createDeck(): { cards: Card[]; frost: FrostCard[] } {
  const trees = COLORS.flatMap((kind) =>
    numbers(TREES_PER_KIND).map((n): TreeCard => ({ id: `tree-${kind}-${n}`, type: 'tree', kind })),
  );
  return {
    cards: [...trees, ...guestPairs().map(guestCard)],
    frost: numbers(FROST_CARDS).map((n) => ({ id: `frost-${n}`, type: 'frost' })),
  };
}

export function colorsOf(card: Card): Color[] {
  return card.type === 'tree' ? [card.kind] : card.halves.map((half) => half.color);
}
