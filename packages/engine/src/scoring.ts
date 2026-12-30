import type { CardId } from './cards';
import { countGroup, countGuest, guestsOn, isFull, SIDES } from './forest';
import type { Forest, PlacedTree } from './forest';
import { GUESTS } from './species';
import type { GuestKind, Side, TreeKind } from './species';

export type TreeScore = {
  cardId: CardId;
  tree: number;
  guests: Partial<Record<Side, number>>;
  total: number;
};
export type ForestScore = { total: number; trees: TreeScore[] };

type Place = { tree: PlacedTree; forest: Forest; others: readonly Forest[] };
type Points = (place: Place) => number;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

const kindsOfTree = (forest: Forest) =>
  new Set(forest.map((tree) => tree.kind).filter((kind) => kind !== 'bare')).size;

const groupsOn = (tree: PlacedTree) =>
  new Set(guestsOn(tree).map((guest) => GUESTS[guest.kind].group));

const TREE_POINTS: Readonly<Record<TreeKind | 'bare', Points>> = {
  bare: () => 0,
  pine: ({ forest }) => countGroup(forest, 'plant'),
  alder: () => 2,
  rowan: ({ forest }) => 2 + countGroup(forest, 'bird'),
  hornbeam: () => 7,
  aspen: ({ tree }) => groupsOn(tree).size,
  yew: ({ tree }) => (isFull(tree) ? 9 : 0),
};

const GUEST_POINTS: Readonly<Record<GuestKind, Points>> = {
  nuthatch: ({ forest }) => kindsOfTree(forest),
  siskin: ({ forest }) => (countGuest(forest, 'siskin') >= 3 ? 4 : 1),
  raven: ({ forest }) => (countGroup(forest, 'large') > 0 ? 7 : 1),
  stork: ({ forest }) => 1 + 2 * countGroup(forest, 'cold-blooded'),
  mistletoe: ({ tree }) => guestsOn(tree).length,
  newt: ({ tree }) => (groupsOn(tree).has('plant') ? 5 : 2),
  slowworm: ({ forest }) => 2 + countGroup(forest, 'insect'),
  anemone: ({ forest }) => Math.min(countGroup(forest, 'plant'), 4),
  morel: () => 1,
  beetle: ({ forest }) => 1 + 2 * countGroup(forest, 'large'),
  elk: ({ tree }) => (tree.kind === 'aspen' ? 11 : 7),
  bison: ({ forest }) => Math.min(forest.length, 8),
  wildcat: ({ tree, forest }) =>
    1 + countGroup(forest, 'bird') + (groupsOn(tree).has('bird') ? 3 : 0),
  weasel: () => 2,
  ivy: ({ tree }) => (isFull(tree) ? 6 : 0),
  hawkmoth: ({ forest, others }) => {
    const own = countGuest(forest, 'hawkmoth');
    return others.every((other) => own > countGuest(other, 'hawkmoth')) ? 5 : 2;
  },
};

function scoreTree(place: Place): TreeScore {
  const guests: Partial<Record<Side, number>> = {};
  for (const side of SIDES) {
    const guest = place.tree.guests[side];
    if (guest) guests[side] = GUEST_POINTS[guest.kind](place);
  }
  const tree = TREE_POINTS[place.tree.kind](place);
  return { cardId: place.tree.cardId, tree, guests, total: tree + sum(Object.values(guests)) };
}

export function scoreForest(forest: Forest, others: readonly Forest[]): ForestScore {
  const trees = forest.map((tree) => scoreTree({ tree, forest, others }));
  return { total: sum(trees.map((tree) => tree.total)), trees };
}

export function scoreSeat(forests: readonly Forest[], seat: number): ForestScore {
  return scoreForest(
    forests[seat]!,
    forests.filter((_, other) => other !== seat),
  );
}
