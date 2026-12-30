import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { countGroup, countGuest, GUESTS, isFull, scoreForest, TREES } from './index';
import type { Forest, GuestKind, PlacedTree, Side, TreeKind } from './index';

type Guests = Partial<Record<Side, GuestKind>>;

let nextId = 0;
const id = () => `card-${++nextId}`;

const tree = (kind: PlacedTree['kind'], guests: Guests = {}): PlacedTree => ({
  cardId: id(),
  kind,
  guests: Object.fromEntries(
    Object.entries(guests).map(([side, guest]) => [side, { cardId: id(), kind: guest }]),
  ),
});

const times = (count: number, make: () => PlacedTree) => Array.from({ length: count }, make);

const FULL: Guests = { above: 'raven', below: 'morel', left: 'weasel', right: 'weasel' };
const ALMOST_FULL: Guests = { above: 'raven', below: 'morel', left: 'weasel' };

const treePoints = (forest: Forest) => scoreForest(forest, []).trees.map((t) => t.tree);

const guestPoints = (forest: Forest, kind: GuestKind, others: readonly Forest[] = []) => {
  const score = scoreForest(forest, others);
  return forest.flatMap((placed, i) =>
    Object.entries(placed.guests)
      .filter(([, guest]) => guest.kind === kind)
      .map(([side]) => score.trees[i]?.guests[side as Side]),
  );
};

type TreeCase = [TreeKind | 'bare', string, Forest, number];

const treeCases: TreeCase[] = [
  ['bare', 'without guests', [tree('bare')], 0],
  ['bare', 'with all sides taken', [tree('bare', FULL)], 0],
  ['pine', 'without plants', [tree('pine')], 0],
  [
    'pine',
    'with 3 plants in the forest',
    [tree('pine', { above: 'mistletoe' }), tree('bare', { below: 'anemone', left: 'ivy' })],
    3,
  ],
  ['alder', 'alone', [tree('alder')], 2],
  ['alder', 'with guests', [tree('alder', FULL)], 2],
  ['rowan', 'without birds', [tree('rowan')], 2],
  [
    'rowan',
    'with 2 birds in the forest',
    [tree('rowan', { above: 'siskin' }), tree('bare', { above: 'raven' })],
    4,
  ],
  ['hornbeam', 'alone', [tree('hornbeam')], 7],
  ['hornbeam', 'with guests', [tree('hornbeam', FULL)], 7],
  ['aspen', 'without guests', [tree('aspen')], 0],
  ['aspen', 'with 2 guests of one group', [tree('aspen', { left: 'elk', right: 'bison' })], 1],
  [
    'aspen',
    'with 4 guests of 4 groups',
    [tree('aspen', { above: 'siskin', below: 'newt', left: 'elk', right: 'ivy' })],
    4,
  ],
  ['yew', 'with 3 sides taken', [tree('yew', ALMOST_FULL)], 0],
  ['yew', 'with all sides taken', [tree('yew', FULL)], 9],
];

type GuestCase = [GuestKind, string, Forest, number[]];

const siskin = () => tree('bare', { above: 'siskin' });
const plant = () => tree('bare', { below: 'anemone' });

const guestCases: GuestCase[] = [
  ['nuthatch', 'on a bare tree only', [tree('bare', { above: 'nuthatch' })], [0]],
  [
    'nuthatch',
    'with 3 pines, 1 yew, 2 bare trees',
    [
      tree('pine', { above: 'nuthatch' }),
      ...times(2, () => tree('pine')),
      tree('yew'),
      ...times(2, () => tree('bare')),
    ],
    [2],
  ],
  ['siskin', 'with 2 siskins', times(2, siskin), [1, 1]],
  ['siskin', 'with 3 siskins', times(3, siskin), [4, 4, 4]],
  ['siskin', 'with 4 siskins', times(4, siskin), [4, 4, 4, 4]],
  ['raven', 'without a large animal', [tree('bare', { above: 'raven' })], [1]],
  [
    'raven',
    'with a bison',
    [tree('bare', { above: 'raven' }), tree('bare', { left: 'bison' })],
    [7],
  ],
  ['stork', 'without cold-blooded animals', [tree('bare', { above: 'stork' })], [1]],
  [
    'stork',
    'with 2 cold-blooded animals',
    [tree('bare', { above: 'stork', below: 'newt' }), tree('bare', { below: 'slowworm' })],
    [5],
  ],
  [
    'mistletoe',
    'alone on its tree',
    [tree('bare', { above: 'mistletoe' }), tree('bare', FULL)],
    [1],
  ],
  [
    'mistletoe',
    'on a full tree',
    [tree('bare', { above: 'mistletoe', below: 'newt', left: 'elk', right: 'ivy' })],
    [4],
  ],
  [
    'newt',
    'with a plant on another tree only',
    [tree('bare', { below: 'newt' }), tree('bare', { above: 'mistletoe' })],
    [2],
  ],
  ['newt', 'with a plant on the same tree', [tree('bare', { below: 'newt', left: 'ivy' })], [5]],
  ['slowworm', 'without insects', [tree('bare', { below: 'slowworm' })], [2]],
  [
    'slowworm',
    'with 2 insects',
    [tree('bare', { below: 'slowworm', left: 'hawkmoth' }), tree('bare', { below: 'beetle' })],
    [4],
  ],
  ['anemone', 'alone', [plant()], [1]],
  ['anemone', 'with 6 plants', times(6, plant), [4, 4, 4, 4, 4, 4]],
  ['morel', 'alone', [tree('bare', { below: 'morel' })], [1]],
  ['morel', 'in pairs', times(2, () => tree('bare', { below: 'morel' })), [1, 1]],
  ['beetle', 'without large animals', [tree('bare', { below: 'beetle' })], [1]],
  [
    'beetle',
    'with 2 large animals',
    [tree('bare', { below: 'beetle', left: 'elk', right: 'bison' })],
    [5],
  ],
  ['elk', 'on a pine', [tree('pine', { left: 'elk' })], [7]],
  ['elk', 'on an aspen', [tree('aspen', { right: 'elk' })], [11]],
  ['bison', 'with 1 tree', [tree('bare', { left: 'bison' })], [1]],
  [
    'bison',
    'with 10 trees, bare ones included',
    [tree('pine', { left: 'bison' }), ...times(9, () => tree('bare'))],
    [8],
  ],
  ['wildcat', 'without birds', [tree('bare', { left: 'wildcat' })], [1]],
  [
    'wildcat',
    'with a bird on another tree',
    [tree('bare', { left: 'wildcat' }), tree('bare', { above: 'siskin' })],
    [2],
  ],
  [
    'wildcat',
    'with a bird on the same tree and one on another',
    [tree('bare', { above: 'raven', left: 'wildcat' }), tree('bare', { above: 'siskin' })],
    [6],
  ],
  ['weasel', 'alone', [tree('bare', { left: 'weasel' })], [2]],
  ['weasel', 'in pairs', [tree('bare', { left: 'weasel', right: 'weasel' })], [2, 2]],
  ['ivy', 'on a tree with 3 sides taken', [tree('bare', { ...ALMOST_FULL, left: 'ivy' })], [0]],
  ['ivy', 'on a full tree', [tree('bare', { ...FULL, left: 'ivy' })], [6]],
];

const moths = (count: number) => times(count, () => tree('bare', { left: 'hawkmoth' }));

describe('scoreForest', () => {
  it.each(treeCases)('scores the tree %s %s', (_kind, _case, forest, expected) => {
    expect(treePoints(forest)[0]).toBe(expected);
  });

  it.each(guestCases)('scores the guest %s %s', (kind, _case, forest, expected) => {
    expect(guestPoints(forest, kind)).toEqual(expected);
  });

  it.each([
    ['fewer', 1, [moths(2)], [2]],
    ['equal numbers of', 2, [moths(2)], [2, 2]],
    ['more', 2, [moths(1)], [5, 5]],
    ['more than one but not all others in', 2, [moths(1), moths(2)], [2, 2]],
    ['no other player for', 1, [], [5]],
  ])('scores the guest hawkmoth with %s hawk-moths', (_case, own, others, expected) => {
    expect(guestPoints(moths(own), 'hawkmoth', others)).toEqual(expected);
  });

  it('has a case for each species', () => {
    expect(new Set(treeCases.map(([kind]) => kind))).toEqual(
      new Set(['bare', ...Object.keys(TREES)]),
    );
    expect(new Set([...guestCases.map(([kind]) => kind), 'hawkmoth'])).toEqual(
      new Set(Object.keys(GUESTS)),
    );
  });

  it('gives 0 for an empty forest', () => {
    expect(scoreForest([], [moths(1)])).toEqual({ total: 0, trees: [] });
  });

  it('gives the parts of each tree and their sum', () => {
    const forest: Forest = [
      { cardId: 'a', kind: 'alder', guests: { left: { cardId: 'b', kind: 'weasel' } } },
      { cardId: 'c', kind: 'hornbeam', guests: {} },
    ];
    expect(scoreForest(forest, [])).toEqual({
      total: 11,
      trees: [
        { cardId: 'a', tree: 2, guests: { left: 2 }, total: 4 },
        { cardId: 'c', tree: 7, guests: {}, total: 7 },
      ],
    });
  });

  it('adds up to the total for every forest', () => {
    const guestFor = (side: Side) =>
      fc.constantFrom(
        ...(Object.keys(GUESTS) as GuestKind[]).filter((kind) => GUESTS[kind].sides.includes(side)),
      );
    const anyTree = fc
      .tuple(
        fc.constantFrom<PlacedTree['kind']>('bare', ...(Object.keys(TREES) as TreeKind[])),
        fc.record(
          {
            above: guestFor('above'),
            below: guestFor('below'),
            left: guestFor('left'),
            right: guestFor('right'),
          },
          { requiredKeys: [] },
        ),
      )
      .map(([kind, guests]) => tree(kind, guests));
    const anyForest = fc.array(anyTree, { maxLength: 12 });

    fc.assert(
      fc.property(anyForest, anyForest, (forest, other) => {
        const score = scoreForest(forest, [other]);
        expect(score.trees.map((t) => t.cardId)).toEqual(forest.map((t) => t.cardId));
        for (const t of score.trees) {
          expect(t.total).toBe(Object.values(t.guests).reduce((a, b) => a + b, t.tree));
        }
        expect(score.total).toBe(score.trees.reduce((a, t) => a + t.total, 0));
      }),
    );
  });
});

describe('counting helpers', () => {
  const forest = [
    tree('pine', { above: 'siskin', below: 'anemone', left: 'ivy' }),
    tree('bare', { above: 'siskin' }),
  ];

  it('counts the guests of one group', () => {
    expect(countGroup(forest, 'plant')).toBe(2);
    expect(countGroup(forest, 'bird')).toBe(2);
    expect(countGroup(forest, 'fungus')).toBe(0);
  });

  it('counts the guests of one species', () => {
    expect(countGuest(forest, 'siskin')).toBe(2);
    expect(countGuest(forest, 'raven')).toBe(0);
  });

  it('calls a tree full only when all four sides are taken', () => {
    expect(isFull(tree('yew', ALMOST_FULL))).toBe(false);
    expect(isFull(tree('yew', FULL))).toBe(true);
  });
});
