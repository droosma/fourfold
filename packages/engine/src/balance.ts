import type { BotLevel } from './bot';
import type { PlayerIndex } from './state';
import { scoreSeat } from './scoring';
import { playGame } from './simulate';
import { GUESTS, TREES } from './species';
import type { GuestKind, TreeKind } from './species';

export type SpeciesBalance = {
  species: TreeKind | GuestKind;
  /** Times that the species is in a forest at the end, for each game. */
  played: number;
  meanPoints: number;
  /** Share of the winning forests that have the species. */
  inWinner: number;
};
export type Balance = {
  games: number;
  turns: [number, number];
  trees: [number, number];
  guests: [number, number];
  scores: { p10: number; p50: number; p90: number };
  starterWins: number;
  draws: number;
  species: SpeciesBalance[];
};

type Tally = { played: number; points: number; winners: number };

const percentile = (sorted: readonly number[], share: number) =>
  sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)]!;

export function measureBalance(seeds: readonly string[], levels: [BotLevel, BotLevel]): Balance {
  const turns: [number, number] = [0, 0];
  const trees: [number, number] = [0, 0];
  const guests: [number, number] = [0, 0];
  const scores: number[] = [];
  const names = [...Object.keys(TREES), ...Object.keys(GUESTS)] as (TreeKind | GuestKind)[];
  const tallies = new Map<string, Tally>(
    names.map((name) => [name, { played: 0, points: 0, winners: 0 }]),
  );
  let starterWins = 0;
  let draws = 0;
  let winningForests = 0;

  for (const seed of seeds) {
    const taken = new Set<string>();
    const { state } = playGame(seed, levels, ({ before }) => {
      const turn = `${before.current}:${before.turn}`;
      if (!taken.has(turn)) turns[before.current]++;
      taken.add(turn);
    });
    const { winners } = state.result!;
    if (winners.length > 1) draws++;
    else if (winners[0] === state.starter) starterWins++;
    winningForests += winners.length;

    const forests = state.players.map((player) => player.forest);
    for (const seat of [0, 1] as PlayerIndex[]) {
      const { forest } = state.players[seat];
      const score = scoreSeat(forests, seat);
      scores.push(score.total);
      trees[seat] += forest.length;
      const present = new Set<Tally>();
      const count = (name: string, points: number) => {
        const tally = tallies.get(name)!;
        tally.played++;
        tally.points += points;
        present.add(tally);
      };
      forest.forEach((tree, index) => {
        const points = score.trees[index]!;
        if (tree.kind !== 'bare') count(tree.kind, points.tree);
        for (const [side, guest] of Object.entries(tree.guests)) {
          guests[seat]++;
          count(guest.kind, points.guests[side as keyof typeof points.guests]!);
        }
      });
      if (winners.includes(seat)) present.forEach((tally) => tally.winners++);
    }
  }

  const games = seeds.length;
  const perGame = ([first, second]: [number, number]): [number, number] => [
    first / games,
    second / games,
  ];
  scores.sort((a, b) => a - b);
  return {
    games,
    turns: perGame(turns),
    trees: perGame(trees),
    guests: perGame(guests),
    scores: {
      p10: percentile(scores, 0.1),
      p50: percentile(scores, 0.5),
      p90: percentile(scores, 0.9),
    },
    starterWins: starterWins / games,
    draws: draws / games,
    species: names.map((species) => {
      const { played, points, winners } = tallies.get(species)!;
      return {
        species,
        played: played / games,
        meanPoints: played === 0 ? 0 : points / played,
        inWinner: winners / winningForests,
      };
    }),
  };
}
