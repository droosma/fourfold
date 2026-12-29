import { describe, expect, it } from 'vitest';
import { GUESTS, TREES } from './index';

const card = { type: 'cards', count: 1 };
const twoCards = { type: 'cards', count: 2 };
const turn = { type: 'turn' };

describe('TREES', () => {
  it.each([
    ['pine', 1, 0, null],
    ['alder', 1, 1, null],
    ['rowan', 2, 0, twoCards],
    ['hornbeam', 3, 0, null],
    ['aspen', 0, 0, null],
    ['yew', 2, 0, turn],
  ] as const)('%s costs %i, draws %i and has its match bonus', (kind, price, draw, bonus) => {
    expect(TREES[kind]).toEqual({ price, draw, bonus });
  });

  it('has 6 kinds', () => {
    expect(Object.keys(TREES)).toHaveLength(6);
  });
});

describe('GUESTS', () => {
  it.each([
    ['nuthatch', 'bird', ['above'], 1, 0, null, false],
    ['siskin', 'bird', ['above'], 0, 0, null, false],
    ['raven', 'bird', ['above'], 2, 0, turn, false],
    ['stork', 'bird', ['above'], 2, 0, card, false],
    ['mistletoe', 'plant', ['above'], 0, 0, null, false],
    ['newt', 'cold-blooded', ['below'], 1, 1, null, false],
    ['slowworm', 'cold-blooded', ['below'], 1, 0, null, false],
    ['anemone', 'plant', ['below'], 0, 0, null, false],
    ['morel', 'fungus', ['below'], 2, 0, null, true],
    ['beetle', 'insect', ['below'], 1, 0, null, false],
    ['elk', 'large', ['left', 'right'], 3, 0, null, false],
    ['bison', 'large', ['left', 'right'], 2, 0, twoCards, false],
    ['wildcat', 'hunter', ['left', 'right'], 2, 0, card, false],
    ['weasel', 'hunter', ['left', 'right'], 1, 1, turn, false],
    ['ivy', 'plant', ['left', 'right'], 0, 0, null, false],
    ['hawkmoth', 'insect', ['left', 'right'], 1, 0, null, false],
  ] as const)('%s matches the rules', (kind, group, sides, price, draw, bonus, lasting) => {
    expect(GUESTS[kind]).toEqual({ group, sides, price, draw, bonus, lasting });
  });

  it('has 16 guests', () => {
    expect(Object.keys(GUESTS)).toHaveLength(16);
  });
});
