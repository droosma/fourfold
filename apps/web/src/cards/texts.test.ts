import { GUESTS, TREES } from '@fourfold/engine';
import type { GuestKind, TreeKind } from '@fourfold/engine';
import { describe, expect, it } from 'vitest';
import { bonusText, effectText, GUEST_TEXT, TREE_TEXT } from './texts';

const kinds = [...Object.keys(TREES), ...Object.keys(GUESTS)] as (TreeKind | GuestKind)[];

describe('card texts', () => {
  it.each(Object.entries({ ...TREE_TEXT, ...GUEST_TEXT }))(
    'names %s and tells its points in at most 90 characters',
    (_, { name, points }) => {
      expect(name).not.toBe('');
      expect(points).not.toBe('');
      expect(points.length).toBeLessThanOrEqual(90);
    },
  );

  it('has a text for each species and the bare tree', () => {
    expect(Object.keys({ ...TREE_TEXT, ...GUEST_TEXT }).sort()).toEqual([...kinds, 'bare'].sort());
  });

  it.each([
    ['alder', 'Get 1 card'],
    ['newt', 'Get 1 card'],
    ['weasel', 'Get 1 card'],
    [
      'morel',
      'From your next turn: get 1 card each time you play a card with a price of 2 or more',
    ],
    ['elk', null],
  ] as const)('tells the effect of %s', (kind, text) => {
    expect(effectText(kind)).toBe(text);
  });

  it.each([
    ['rowan', 'Match: get 2 cards'],
    ['stork', 'Match: get 1 card'],
    ['yew', 'Match: another turn'],
    ['pine', null],
  ] as const)('tells the match bonus of %s', (kind, text) => {
    expect(bonusText(kind)).toBe(text);
  });
});
