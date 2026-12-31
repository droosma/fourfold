import type { GameEvent } from '@fourfold/engine';
import { describe, expect, it } from 'vitest';

import {
  CLAIM_QUIET_MS,
  IDLE_GAME_MS,
  JOIN_WAIT_MS,
  KEEP_FINISHED_MS,
  LIVE_TURN_MS,
  RELAXED_TURN_MS,
  deadlineAfter,
  nextAlarm,
} from '../src/clock.js';
import type { Room, StoredGame } from '../src/storage.js';

const game = (deadline: number | null, result: object | null = null, movedAt = 1_500) =>
  ({ deadline, movedAt, state: { result } }) as StoredGame;

const drew: GameEvent = { type: 'drew', player: 0, source: 'pile', card: null };

describe('deadlineAfter', () => {
  it.each([
    ['keeps the deadline after the first draw of two', 5_000, 60_000],
    ['leaves some quiet seconds after a move at the end', 55_000, 55_000 + CLAIM_QUIET_MS],
    ['gives the full time again when the time is over', 60_000, 60_000 + LIVE_TURN_MS],
  ])('%s', (_case, now, expected) => {
    expect(deadlineAfter([drew], game(60_000), now, 'live')).toBe(expected);
  });

  it.each<GameEvent>([
    { type: 'turnEnded', player: 0, next: 1 },
    { type: 'anotherTurn', player: 0 },
  ])('gives a full turn after $type', (event) => {
    expect(deadlineAfter([drew, event], game(60_000), 5_000, 'live')).toBe(5_000 + LIVE_TURN_MS);
  });

  it('gives the next turn of a relaxed game 3 days', () => {
    const turnEnded: GameEvent = { type: 'turnEnded', player: 0, next: 1 };

    expect(deadlineAfter([turnEnded], game(60_000), 5_000, 'relaxed')).toBe(
      5_000 + RELAXED_TURN_MS,
    );
  });

  it('has no deadline after the end', () => {
    expect(deadlineAfter([], game(60_000, {}), 5_000, 'live')).toBeNull();
  });
});

describe('nextAlarm', () => {
  const room = { createdAt: 1_000 } as Room;

  it('is the expiry of a game that is not dealt', () => {
    expect(nextAlarm(room, null, 2_000)).toBe(1_000 + JOIN_WAIT_MS);
  });

  it('counts the expiry from the second player', () => {
    expect(nextAlarm({ ...room, waitingSince: 1_800 }, null, 2_000)).toBe(1_800 + JOIN_WAIT_MS);
  });

  it('ends a running game a day after the last move, whatever the turn', () => {
    expect(nextAlarm(room, game(60_000), 90_000)).toBe(1_500 + IDLE_GAME_MS);
  });

  it('deletes a finished game a day after the end', () => {
    expect(nextAlarm(room, game(null, {}), 2_000)).toBe(1_500 + KEEP_FINISHED_MS);
  });

  it('is never before now', () => {
    const late = 2_000 + KEEP_FINISHED_MS;
    expect(nextAlarm(room, game(null, {}), late)).toBe(late);
  });
});
