import { describe, expect, it } from 'vitest';
import { applyAction, concede } from './index';
import type { PlacedTree } from './index';
import { deepFreeze, gameWith } from './test-support';

const hornbeam: PlacedTree = { cardId: 'tree-hornbeam-1', kind: 'hornbeam', guests: {} };

describe('concede', () => {
  it.each([
    { loser: 0, reason: 'resign', winners: [1] },
    { loser: 1, reason: 'resign', winners: [0] },
    { loser: 0, reason: 'timeout', winners: [1] },
    { loser: 1, reason: 'timeout', winners: [0] },
  ] as const)('lets the other seat win when seat $loser ends by $reason', (end) => {
    const state = gameWith({}, { [end.loser]: { forest: [hornbeam] } });
    const conceded = concede(state, end.loser, end.reason);
    const scores = end.loser === 0 ? [7, 0] : [0, 7];
    const result = { scores, winners: end.winners, reason: end.reason };
    expect(conceded).toEqual({
      ok: true,
      value: { state: { ...state, result }, events: [{ type: 'gameEnded', result }] },
    });
  });

  it('refuses a finished game', () => {
    const state = gameWith({ result: { scores: [7, 0], winners: [0], reason: 'completed' } });
    expect(concede(state, 0, 'resign')).toEqual({ ok: false, error: 'game-over' });
  });

  it('stops the actions of the game', () => {
    const conceded = concede(gameWith(), 1, 'resign');
    if (!conceded.ok) throw new Error(conceded.error);
    const state = deepFreeze(conceded.value.state);
    const applied = applyAction(state, 0, { type: 'draw', source: 'pile' });
    expect(applied).toEqual({ ok: false, error: 'game-over' });
  });
});
