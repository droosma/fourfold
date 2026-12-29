import { describe, expect, it } from 'vitest';
import { colorsOf, createDeck, GUESTS, TREES } from './index';
import type { GuestCard, GuestKind, Side, TreeCard } from './index';

const ABOVE = ['nuthatch', 'siskin', 'raven', 'stork', 'mistletoe'] as const;
const BELOW = ['newt', 'slowworm', 'anemone', 'morel', 'beetle'] as const;
const BESIDE = ['elk', 'bison', 'wildcat', 'weasel', 'ivy', 'hawkmoth'] as const;

const { cards, frost } = createDeck();
const trees = cards.filter((c): c is TreeCard => c.type === 'tree');
const guestCards = cards.filter((c): c is GuestCard => c.type === 'guests');
const halves = guestCards.flatMap((c) => c.halves);

const count = (kind: GuestKind, side: Side) =>
  halves.filter((h) => h.kind === kind && h.side === side).length;

const pairs = (first: Side, second: Side) =>
  guestCards
    .filter((c) => c.halves[0].side === first && c.halves[1].side === second)
    .map((c) => `${c.halves[0].kind}+${c.halves[1].kind}`)
    .sort();

describe('createDeck', () => {
  it('gives 82 cards with unique ids, 3 of them frost', () => {
    expect(trees).toHaveLength(30);
    expect(guestCards).toHaveLength(49);
    expect(frost.map((c) => c.type)).toEqual(['frost', 'frost', 'frost']);
    expect(new Set([...cards, ...frost].map((c) => c.id)).size).toBe(82);
  });

  it('has 5 trees of each kind', () => {
    for (const kind of Object.keys(TREES)) {
      expect(trees.filter((t) => t.kind === kind)).toHaveLength(5);
    }
  });

  it('pairs each above guest with each below guest once', () => {
    expect(pairs('above', 'below')).toEqual(
      ABOVE.flatMap((a) => BELOW.map((b) => `${a}+${b}`)).sort(),
    );
    for (const kind of ABOVE) expect(count(kind, 'above')).toBe(5);
    for (const kind of BELOW) expect(count(kind, 'below')).toBe(5);
  });

  it('pairs each side guest on the left with the next 4 on the right', () => {
    expect(pairs('left', 'right')).toEqual(
      BESIDE.flatMap((left, i) =>
        [1, 2, 3, 4].map((step) => `${left}+${BESIDE[(i + step) % 6]}`),
      ).sort(),
    );
    for (const kind of BESIDE) {
      expect(count(kind, 'left')).toBe(4);
      expect(count(kind, 'right')).toBe(4);
    }
  });

  it('puts each guest only on a side that its species allows', () => {
    for (const half of halves) expect(GUESTS[half.kind].sides).toContain(half.side);
  });

  it('spreads each color over 16 or 17 of the 98 halves', () => {
    expect(halves).toHaveLength(98);
    for (const color of Object.keys(TREES)) {
      expect([16, 17]).toContain(halves.filter((h) => h.color === color).length);
    }
  });

  it('never gives a card the same color twice', () => {
    for (const card of guestCards) expect(card.halves[0].color).not.toBe(card.halves[1].color);
  });

  it('gives each guest at least 3 different colors', () => {
    for (const kind of Object.keys(GUESTS)) {
      const colors = new Set(halves.filter((h) => h.kind === kind).map((h) => h.color));
      expect(colors.size).toBeGreaterThanOrEqual(3);
    }
  });

  it('gives the same deck each time, in new objects', () => {
    const first = createDeck();
    const second = createDeck();
    expect(second).toEqual(first);
    const objects = (deck: typeof first) => [
      deck,
      deck.cards,
      deck.frost,
      ...deck.cards,
      ...deck.frost,
      ...deck.cards.flatMap((c) => (c.type === 'guests' ? [c.halves, ...c.halves] : [])),
    ];
    const seen = new Set<object>(objects(first));
    expect(objects(second).filter((o) => seen.has(o))).toEqual([]);
  });
});

describe('colorsOf', () => {
  it('gives a tree its own kind', () => {
    for (const tree of trees) expect(colorsOf(tree)).toEqual([tree.kind]);
  });

  it('gives a guest card the colors of both halves', () => {
    for (const card of guestCards) {
      expect(colorsOf(card)).toEqual([card.halves[0].color, card.halves[1].color]);
    }
  });
});
