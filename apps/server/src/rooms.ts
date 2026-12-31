import type { Env } from './env.js';

export function findRoom(env: Env, gameId: string) {
  try {
    return env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));
  } catch {
    return null;
  }
}
