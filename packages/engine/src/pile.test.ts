import { describe, expect, it } from 'vitest';
import { takeTop } from './index';
import type { PlacedTree } from './index';
import { frostCards, gameWith, guests, ids, trees } from './test-support';

const frost = frostCards[0]!;
const hornbeam: PlacedTree = { cardId: 'tree-hornbeam-1', kind: 'hornbeam', guests: {} };

describe('takeTop', () => {
  it('takes the top card of the pile', () => {
    const state = gameWith();
    const taken = takeTop(state);
    expect(taken.card).toEqual(guests[0]);
    expect(ids(taken.state.pile)).toEqual(ids(guests.slice(1, 10)));
    expect(taken.events).toEqual([]);
  });

  it('lays each frost card aside and takes the next card', () => {
    const state = gameWith({ pile: [frost, frost, trees[0]!, trees[1]!] });
    const taken = takeTop(state);
    expect(taken.card).toEqual(trees[0]);
    expect(taken.state).toMatchObject({ frost: 2, pile: [trees[1]], result: null });
    expect(taken.events).toEqual([
      { type: 'frost', count: 1 },
      { type: 'frost', count: 2 },
    ]);
  });

  it.each([
    { forests: [[hornbeam], []], scores: [7, 0], winners: [0] },
    { forests: [[], [hornbeam]], scores: [0, 7], winners: [1] },
    { forests: [[hornbeam], [hornbeam]], scores: [7, 7], winners: [0, 1] },
  ])('ends the game at the third frost card with scores $scores', ({ forests, ...expected }) => {
    const result = { ...expected, reason: 'completed' };
    const state = gameWith(
      { frost: 2, pile: [frost, trees[0]!] },
      { 0: { forest: forests[0] }, 1: { forest: forests[1] } },
    );
    const taken = takeTop(state);
    expect(taken.card).toBeNull();
    expect(taken.state).toMatchObject({ frost: 3, result });
    expect(taken.events).toEqual([
      { type: 'frost', count: 3 },
      { type: 'gameEnded', result },
    ]);
  });
});
