import type { Outcome, PlayerStats } from '@fourfold/protocol';

export type StatsTotal = {
  outcome: Outcome;
  games: number;
  score: number;
  bestScore: number;
  timeouts: number;
};

export type StatsCounts = {
  totals: StatsTotal[];
  streak: PlayerStats['streak'];
};

const ratio = (part: number, whole: number) => (whole === 0 ? null : part / whole);

export function statsOf({ totals, streak }: StatsCounts): PlayerStats {
  const sum = (of: (row: StatsTotal) => number) =>
    totals.reduce((total, row) => total + of(row), 0);
  const gamesWith = (outcome: Outcome) => sum((row) => (row.outcome === outcome ? row.games : 0));
  const games = sum((row) => row.games);
  const won = gamesWith('won');
  return {
    games,
    won,
    lost: gamesWith('lost'),
    drawn: gamesWith('draw'),
    winRate: ratio(won, games),
    averageScore: ratio(
      sum((row) => row.score),
      games,
    ),
    bestScore: games === 0 ? null : Math.max(...totals.map((row) => row.bestScore)),
    streak,
    strikes: sum((row) => row.timeouts),
  };
}
