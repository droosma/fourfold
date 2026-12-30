import { describe, expect, it } from 'vitest';
import { applyAction, chooseAction, newGame, viewFor } from './index';
import type { BotLevel, PlayerIndex } from './index';

const ACTION_LIMIT = 400;
const TIMEOUT = 120_000;

/** Returns the share of games that `first` won; a draw counts half. */
function series(first: BotLevel, second: BotLevel, games: number): number {
  let wins = 0;
  for (let game = 0; game < games; game++) {
    const seat = (game % 2) as PlayerIndex;
    const starter = (Math.floor(game / 2) % 2) as PlayerIndex;
    let state = newGame(`bot-${game}`, starter);
    let actions = 0;
    while (!state.result && actions < ACTION_LIMIT) {
      const player = state.current;
      const level = player === seat ? first : second;
      const action = chooseAction(viewFor(state, player), level, `bot-${game}`);
      const applied = applyAction(state, player, action);
      if (!applied.ok) throw new Error(`${level}, game ${game}: ${applied.error}`);
      state = applied.value.state;
      actions++;
    }
    if (!state.result) throw new Error(`${first} against ${second}, game ${game}: no end`);
    const { winners } = state.result;
    if (winners.includes(seat)) wins += 1 / winners.length;
  }
  return wins / games;
}

describe('whole games between bots', () => {
  it.each<[BotLevel, BotLevel]>([
    ['easy', 'easy'],
    ['normal', 'normal'],
    ['hard', 'hard'],
    ['hard', 'easy'],
  ])(
    'allows every action of %s against %s',
    (first, second) => {
      expect(() => series(first, second, 100)).not.toThrow();
    },
    TIMEOUT,
  );

  it(
    'lets normal beat easy in at least 65% of the games',
    () => {
      expect(series('normal', 'easy', 200)).toBeGreaterThanOrEqual(0.65);
    },
    TIMEOUT,
  );

  it(
    'lets hard beat normal in at least half of the games',
    () => {
      expect(series('hard', 'normal', 200)).toBeGreaterThanOrEqual(0.5);
    },
    TIMEOUT,
  );
});
