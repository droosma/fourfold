import { describe, expect, it } from 'vitest';
import { measureBalance, playGame, scoreForest } from './index';

describe('measureBalance', () => {
  it('reports the end of the games that it plays', () => {
    const { state } = playGame('one', ['normal', 'normal']);
    const [first, second] = state.players.map((player) => player.forest);
    const scores = [scoreForest(first!, [second!]).total, scoreForest(second!, [first!]).total];

    const balance = measureBalance(['one'], ['normal', 'normal']);

    expect(balance.trees).toEqual([first!.length, second!.length]);
    expect(balance.scores.p10).toBe(Math.min(...scores));
    expect(balance.scores.p90).toBe(Math.max(...scores));
    expect(balance.starterWins).toBe(scores[0]! > scores[1]! ? 1 : 0);
    expect(balance.turns[0] + balance.turns[1]).toBe(state.turn);
    expect(balance.species).toHaveLength(22);
    const guests = balance.species.slice(6).reduce((total, { played }) => total + played, 0);
    expect(guests).toBe(balance.guests[0] + balance.guests[1]);
  });
});
