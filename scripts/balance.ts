import { parseArgs } from 'node:util';
import { measureBalance } from '../packages/engine/src/index';
import type { BotLevel } from '../packages/engine/src/index';

const LEVELS: readonly BotLevel[] = ['easy', 'normal', 'hard'];

function fail(): never {
  console.error(`Usage: npm run balance -- [--games <n>] [--level ${LEVELS.join('|')}]`);
  process.exit(1);
}

function options() {
  try {
    return parseArgs({
      options: {
        games: { type: 'string', default: '500' },
        level: { type: 'string', default: 'normal' },
      },
    }).values;
  } catch {
    return fail();
  }
}

const values = options();
const games = Number(values.games);
const level = LEVELS.find((known) => known === values.level);
if (!Number.isInteger(games) || games < 1 || !level) fail();

const seeds = Array.from({ length: games }, (_, game) => `balance-${game}`);
const balance = measureBalance(seeds, [level, level]);

const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
const row = (name: string, cells: readonly string[]) =>
  name.padEnd(18) + cells.map((cell) => cell.padStart(14)).join('');
const seats = (name: string, pair: [number, number]) =>
  row(
    name,
    pair.map((value) => value.toFixed(1)),
  );

console.log(
  [
    `${balance.games} games, ${level} against ${level}`,
    '',
    row('Mean per game', ['starting seat', 'other seat']),
    seats('Turns', balance.turns),
    seats('Trees', balance.trees),
    seats('Guests', balance.guests),
    '',
    `Scores at 10, 50 and 90 percent: ${Object.values(balance.scores).join(', ')}`,
    `The starting seat wins: ${percent(balance.starterWins)} (draws: ${percent(balance.draws)})`,
    '',
    row('Species', ['played a game', 'mean points', 'in winner']),
    ...balance.species.map(({ species, played, meanPoints, inWinner }) =>
      row(species, [played.toFixed(2), meanPoints.toFixed(2), percent(inWinner)]),
    ),
  ].join('\n'),
);
