import { MyGames, PlayerStats } from '@fourfold/protocol';
import type { FinishedGameItem, Outcome, Pace } from '@fourfold/protocol';
import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { type FinishedGame, saveGame } from '../src/games.js';
import { ORIGIN, type SignedIn, signIn } from './helpers.js';

const START = 1_900_000_000_000;

type Made = {
  outcome: Outcome;
  scores: [own: number, other: number];
  reason?: FinishedGame['endReason'];
  pace?: Pace;
  seat?: 0 | 1;
};

async function save(player: SignedIn, other: SignedIn, made: Made, at: number) {
  const { outcome, scores, reason = 'completed', pace = 'live', seat = 0 } = made;
  const otherSeat = seat === 0 ? 1 : 0;
  const bySeat = <T>(own: T, theirs: T): [T, T] => (seat === 0 ? [own, theirs] : [theirs, own]);
  const summary = (score: number, lost: boolean) => ({
    score,
    trees: 0,
    guests: 0,
    timeouts: reason === 'timeout' && lost ? 1 : 0,
    turns: 0,
  });
  const gameId = crypto.randomUUID();
  await saveGame(env.DB, {
    gameId,
    pace,
    startedAt: START,
    endedAt: START + at,
    starter: 0,
    endReason: reason,
    winners: outcome === 'draw' ? [0, 1] : [outcome === 'won' ? seat : otherSeat],
    playerIds: bySeat(player.player.id, other.player.id),
    summaries: bySeat(
      summary(scores[0], outcome === 'lost'),
      summary(scores[1], outcome === 'won'),
    ),
  });
  return gameId;
}

async function playerWith(games: Made[]) {
  const player = await signIn();
  const other = await signIn(Date.now(), 'Bo');
  const ids: string[] = [];
  for (const [at, made] of games.entries()) {
    ids.push(await save(player, other, made, at));
  }
  return { player, other, ids };
}

const get = (path: string, player?: SignedIn) =>
  SELF.fetch(`${ORIGIN}${path}`, { headers: player ? { cookie: player.cookie } : {} });

async function statsFor(player: SignedIn) {
  const response = await get('/api/me/stats', player);
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  return PlayerStats.parse(await response.json());
}

async function finishedFor(player: SignedIn) {
  const response = await get('/api/me/games', player);
  expect(response.status).toBe(200);
  return MyGames.parse(await response.json()).finished;
}

const win: Made = { outcome: 'won', scores: [40, 30] };
const loss: Made = { outcome: 'lost', scores: [20, 30] };
const draw: Made = { outcome: 'draw', scores: [25, 25] };

const TWELVE: Made[] = [
  { outcome: 'won', scores: [50, 41] },
  { outcome: 'won', scores: [62, 30], seat: 1 },
  { outcome: 'lost', scores: [33, 44] },
  { outcome: 'draw', scores: [45, 45] },
  { outcome: 'won', scores: [71, 70], pace: 'relaxed' },
  { outcome: 'lost', scores: [12, 9], reason: 'timeout' },
  { outcome: 'won', scores: [28, 55], reason: 'resign', seat: 1 },
  { outcome: 'won', scores: [8, 3], reason: 'timeout' },
  { outcome: 'lost', scores: [39, 60], reason: 'resign' },
  { outcome: 'won', scores: [57, 56] },
  { outcome: 'lost', scores: [21, 48], reason: 'timeout', seat: 1 },
  { outcome: 'lost', scores: [6, 66], pace: 'relaxed' },
];

describe('GET /api/me/stats', () => {
  it('has the numbers of a count by hand over 12 games', async () => {
    const { player } = await playerWith(TWELVE);

    expect(await statsFor(player)).toEqual({
      games: 12,
      won: 6,
      lost: 5,
      drawn: 1,
      winRate: 0.5,
      averageScore: 36,
      bestScore: 71,
      streak: { outcome: 'lost', length: 2 },
      strikes: 2,
    });
  });

  it('has only zeros and nulls without games', async () => {
    expect(await statsFor(await signIn())).toEqual({
      games: 0,
      won: 0,
      lost: 0,
      drawn: 0,
      winRate: null,
      averageScore: null,
      bestScore: null,
      streak: null,
      strikes: 0,
    });
  });

  it.each<[string, Made[], PlayerStats['streak']]>([
    ['counts the latest wins', [loss, win, win], { outcome: 'won', length: 2 }],
    ['counts a row of losses only', [loss, loss, loss], { outcome: 'lost', length: 3 }],
    ['changes sides', [win, win, loss], { outcome: 'lost', length: 1 }],
    ['ends at a draw', [win, win, draw], null],
    ['starts again after a draw', [win, draw, win], { outcome: 'won', length: 1 }],
  ])('%s', async (_, games, streak) => {
    const { player } = await playerWith(games);

    expect((await statsFor(player)).streak).toEqual(streak);
  });

  it('does not count a draw as a win', async () => {
    const { player } = await playerWith([draw]);

    expect(await statsFor(player)).toMatchObject({ won: 0, drawn: 1, winRate: 0 });
  });

  it('answers for the signed-in player only', async () => {
    const { player, other } = await playerWith([win]);
    const stranger = await signIn();

    const response = await get(`/api/me/stats?playerId=${player.player.id}`, stranger);

    expect(PlayerStats.parse(await response.json()).games).toBe(0);
    expect(await statsFor(other)).toMatchObject({ won: 0, lost: 1 });
    expect((await get('/api/me/stats')).status).toBe(401);
    expect((await get(`/api/players/${player.player.id}/stats`, stranger)).status).toBe(404);
  });
});

describe('finished in GET /api/me/games', () => {
  it('gives each seat its own score and outcome first', async () => {
    const { player, other, ids } = await playerWith([
      { outcome: 'won', scores: [62, 30], seat: 1, pace: 'relaxed', reason: 'resign' },
    ]);
    const item: FinishedGameItem = {
      gameId: ids[0]!,
      endedAt: START,
      pace: 'relaxed',
      opponent: 'Bo',
      outcome: 'won',
      reason: 'resign',
      scores: [62, 30],
    };

    expect(await finishedFor(player)).toEqual([item]);
    expect(await finishedFor(other)).toEqual([
      { ...item, opponent: 'Mira', outcome: 'lost', scores: [30, 62] },
    ]);
  });

  it('lists the last 50 games, newest first', async () => {
    const { player, ids } = await playerWith(Array.from({ length: 51 }, () => win));

    const finished = await finishedFor(player);

    expect(finished.map(({ gameId }) => gameId)).toEqual(ids.slice(1).reverse());
  });

  it('has no name for a deleted opponent', async () => {
    const { player, other } = await playerWith([win]);
    const response = await SELF.fetch(`${ORIGIN}/api/me`, {
      method: 'DELETE',
      headers: { cookie: other.cookie, origin: ORIGIN },
    });
    expect(response.status).toBe(204);

    expect(await finishedFor(player)).toMatchObject([{ opponent: null, scores: [40, 30] }]);
  });
});
