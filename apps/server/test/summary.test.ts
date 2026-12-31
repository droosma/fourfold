import { applyAction, concede, newGame } from '@fourfold/engine';
import type { GameEvent } from '@fourfold/engine';
import { describe, expect, it } from 'vitest';

import { summarize, turnsAfter } from '../src/summary.js';

const state = newGame('seed', 0);

describe('turnsAfter', () => {
  it('counts an ended turn, also before an extra turn', () => {
    const ended: GameEvent[] = [{ type: 'turnEnded', player: 1, next: 1 }];

    expect(turnsAfter([2, 3], state, ended)).toEqual([2, 4]);
  });

  it('counts the turn that completes the game, and no conceded one', () => {
    const completed = {
      ...state,
      result: { scores: [1, 2], winners: [1 as const], reason: 'completed' as const },
    };
    const conceded = concede(state, 0, 'resign');
    if (!conceded.ok) throw new Error(conceded.error);

    expect(turnsAfter([2, 3], completed, [])).toEqual([3, 3]);
    expect(turnsAfter([2, 3], conceded.value.state, conceded.value.events)).toEqual([2, 3]);
  });

  it('counts nothing for the first of two draws', () => {
    const drawn = applyAction(state, 0, { type: 'draw', source: 'pile' });
    if (!drawn.ok) throw new Error(drawn.error);

    expect(turnsAfter([0, 0], drawn.value.state, drawn.value.events)).toEqual([0, 0]);
  });
});

describe('summarize', () => {
  it('counts the trees and guests, and a timeout for the loser only', () => {
    const forest = [
      {
        cardId: 'a',
        kind: 'bare' as const,
        guests: {
          above: { cardId: 'b', kind: 'morel' as const },
          left: { cardId: 'c', kind: 'ivy' as const },
        },
      },
      { cardId: 'd', kind: 'pine' as const, guests: {} },
    ];
    const played = {
      ...state,
      players: [{ ...state.players[0], forest }, state.players[1]] as typeof state.players,
    };
    const result = { scores: [3, 0], winners: [1 as const], reason: 'timeout' as const };

    expect(summarize(played, result, [4, 5])).toEqual([
      { score: 3, trees: 2, guests: 2, timeouts: 1, turns: 4 },
      { score: 0, trees: 0, guests: 0, timeouts: 0, turns: 5 },
    ]);
  });
});
