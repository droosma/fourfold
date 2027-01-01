import type { GameEvent } from '@fourfold/engine';
import type { Pace } from '@fourfold/protocol';

import type { Room, StoredGame } from './storage.js';

export const JOIN_WAIT_MS = 10 * 60 * 1000;
export const KEEP_FINISHED_MS = 24 * 60 * 60 * 1000;
export const LIVE_TURN_MS = 60_000;
export const CLAIM_QUIET_MS = 10_000;
export const IDLE_GAME_MS = 24 * 60 * 60 * 1000;
export const MAX_REMOVALS = 35;
export const RELAXED_TURN_MS = 3 * 24 * 60 * 60 * 1000;
export const RELAXED_IDLE_GAME_MS = 14 * 24 * 60 * 60 * 1000;
export const RELAXED_LINK_MS = 7 * 24 * 60 * 60 * 1000;
export const SEARCH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const LIVE_NOBODY_MS = 60_000;
export const LIVE_STRUCK_WAIT_MS = 20_000;
export const LIVE_JOIN_MS = 15_000;
export const LIVE_RESUME_MS = 60_000;
export const JOIN_CHECK_KEPT_MS = 60 * 60 * 1000;
export const LIVE_RETRY_MS = 5000;
export const REMATCH_TTL_MS = 10 * 60 * 1000;
export const RELAXED_REMATCH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const REMATCH_RETRY_MS = 5000;
export const REMIND_BEFORE_MS = 12 * 60 * 60 * 1000;

export const turnMs = (pace: Pace) => (pace === 'relaxed' ? RELAXED_TURN_MS : LIVE_TURN_MS);

export const idleGameMs = (pace: Pace) =>
  pace === 'relaxed' ? RELAXED_IDLE_GAME_MS : IDLE_GAME_MS;

export const rematchTtlMs = (pace: Pace) =>
  pace === 'relaxed' ? RELAXED_REMATCH_TTL_MS : REMATCH_TTL_MS;

export const inviteEndsAt = (pace: Pace, askedAt: number) =>
  askedAt + (pace === 'relaxed' ? RELAXED_LINK_MS : JOIN_WAIT_MS);

export const relaxedLinkWaits = ({ pace, seats }: Room) =>
  pace === 'relaxed' && seats[1].playerId === null;

export function deadlineAfter(
  events: readonly GameEvent[],
  game: StoredGame,
  now: number,
  pace: Pace,
): number | null {
  if (game.state.result) {
    return null;
  }
  const newTurn = events.some(({ type }) => type === 'turnEnded' || type === 'anotherTurn');
  if (newTurn || game.deadline === null || now >= game.deadline) {
    return now + turnMs(pace);
  }
  return Math.max(game.deadline, now + CLAIM_QUIET_MS);
}

export function withReminder(game: StoredGame, pace: Pace): StoredGame {
  const next = { ...game };
  delete next.remindAt;
  if (pace === 'relaxed' && next.deadline !== null) {
    next.remindAt = next.deadline - REMIND_BEFORE_MS;
  }
  return next;
}

export const rowRetryDelay = (attempts: number) =>
  Math.min(5_000 * 2 ** (attempts - 1), 60 * 60 * 1000);

export const voteEndsAt = ({ pace, rematch }: Room): number | null =>
  rematch && rematch.gameId === undefined ? rematch.askedAt + rematchTtlMs(pace) : null;

export function roomEndsAt(room: Room, game: StoredGame | null): number {
  if (!game) {
    if (relaxedLinkWaits(room)) {
      return room.createdAt + RELAXED_LINK_MS;
    }
    return (room.waitingSince ?? room.createdAt) + JOIN_WAIT_MS;
  }
  if (game.unsaved) {
    return Infinity;
  }
  if (game.state.result) {
    return Math.max(game.movedAt + KEEP_FINISHED_MS, voteEndsAt(room) ?? 0);
  }
  return game.movedAt + idleGameMs(room.pace);
}

export function nextAlarm(room: Room, game: StoredGame | null, now: number): number {
  const end = roomEndsAt(room, game);
  const due = [
    game?.rowDue?.at,
    game?.remindAt,
    voteEndsAt(room),
    room.rematch?.retryAt,
    room.staleClaims?.at,
  ];
  return Math.max(now, Math.min(end, ...due.map((at) => at ?? end)));
}
