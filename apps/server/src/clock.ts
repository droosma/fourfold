import type { GameEvent } from '@fourfold/engine';

import type { Room, StoredGame } from './storage.js';

export const JOIN_WAIT_MS = 10 * 60 * 1000;
export const KEEP_FINISHED_MS = 24 * 60 * 60 * 1000;
export const LIVE_TURN_MS = 60_000;
export const CLAIM_QUIET_MS = 10_000;
export const IDLE_GAME_MS = 24 * 60 * 60 * 1000;
export const MAX_REMOVALS = 35;

export function deadlineAfter(
  events: readonly GameEvent[],
  game: StoredGame,
  now: number,
): number | null {
  if (game.state.result) {
    return null;
  }
  const newTurn = events.some(({ type }) => type === 'turnEnded' || type === 'anotherTurn');
  if (newTurn || game.deadline === null || now >= game.deadline) {
    return now + LIVE_TURN_MS;
  }
  return Math.max(game.deadline, now + CLAIM_QUIET_MS);
}

export const rowRetryDelay = (attempts: number) =>
  Math.min(5_000 * 2 ** (attempts - 1), 60 * 60 * 1000);

export function roomEndsAt(room: Room, game: StoredGame | null): number {
  if (!game) {
    return (room.waitingSince ?? room.createdAt) + JOIN_WAIT_MS;
  }
  return game.movedAt + (game.state.result ? KEEP_FINISHED_MS : IDLE_GAME_MS);
}

export function nextAlarm(room: Room, game: StoredGame | null, now: number): number {
  const end = roomEndsAt(room, game);
  return Math.max(now, Math.min(end, game?.rowDue?.at ?? end));
}
