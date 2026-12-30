import { describe, expect, it } from 'vitest';
import { GUESTS, TREES, measureBalance, playGame, scoreForest } from './index';
import type { BotLevel, PlacedTree } from './index';

const FIXED_SEEDS = ['balance-0', 'balance-1', 'balance-2', 'balance-3'];
const SEARCH_LIMIT = 1000;
const LEVELS: [BotLevel, BotLevel] = ['easy', 'easy'];

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

function guestsIn(forest: PlacedTree[]) {
  return forest.flatMap((tree) => Object.values(tree.guests));
}

function playedGame(seed: string) {
  const turns = [new Set<number>(), new Set<number>()] as const;
  const { state } = playGame(seed, LEVELS, ({ before }) => {
    turns[before.current].add(before.turn);
  });
  const { winners } = state.result!;
  const forests = ([0, 1] as const).map((seat) => {
    const { forest } = state.players[seat];
    const score = scoreForest(forest, [state.players[seat === 0 ? 1 : 0].forest]);
    const species = forest.flatMap((tree, index) => {
      const points = score.trees[index]!;
      const guests = Object.entries(tree.guests).map(([side, guest]) => ({
        name: guest.kind,
        points: points.guests[side as keyof typeof points.guests]!,
      }));
      return tree.kind === 'bare' ? guests : [{ name: tree.kind, points: points.tree }, ...guests];
    });
    return {
      turns: turns[seat].size,
      trees: forest.length,
      guests: guestsIn(forest).length,
      score: score.total,
      won: winners.includes(seat),
      species,
    };
  });
  return {
    forests,
    draw: winners.length > 1,
    starterWon: winners.length === 1 && winners[0] === state.starter,
  };
}

function drawnSeed() {
  for (let game = FIXED_SEEDS.length; game < SEARCH_LIMIT; game++) {
    const seed = `balance-${game}`;
    if (playedGame(seed).draw) return seed;
  }
  throw new Error(`No drawn game in ${SEARCH_LIMIT} seeds`);
}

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

  it(
    'reports the means, the shares and the percentiles of several games',
    { timeout: 120_000 },
    () => {
      const seeds = [...FIXED_SEEDS, drawnSeed()];
      const games = seeds.map(playedGame);
      const forests = games.flatMap((game) => game.forests);
      const winning = forests.filter((forest) => forest.won);
      const scores = forests.map((forest) => forest.score).sort((a, b) => a - b);
      const perGame = (key: 'turns' | 'trees' | 'guests') =>
        [0, 1].map((seat) => sum(games.map((game) => game.forests[seat]![key])) / seeds.length);
      const species = [...Object.keys(TREES), ...Object.keys(GUESTS)].map((name) => {
        const points = forests
          .flatMap((forest) => forest.species)
          .filter((found) => found.name === name)
          .map((found) => found.points);
        const winningWith = winning.filter((forest) =>
          forest.species.some((found) => found.name === name),
        );
        return {
          species: name,
          played: points.length / seeds.length,
          meanPoints: points.length === 0 ? 0 : sum(points) / points.length,
          inWinner: winningWith.length / winning.length,
        };
      });
      const draws = games.filter((game) => game.draw).length;
      const starterWins = games.filter((game) => game.starterWon).length;
      expect(starterWins).toBeGreaterThan(0);

      expect(measureBalance(seeds, LEVELS)).toEqual({
        games: seeds.length,
        turns: perGame('turns'),
        trees: perGame('trees'),
        guests: perGame('guests'),
        scores: { p10: scores[0], p50: scores[4], p90: scores[8] },
        starterWins: starterWins / seeds.length,
        draws: draws / seeds.length,
        species,
      });
    },
  );
});
