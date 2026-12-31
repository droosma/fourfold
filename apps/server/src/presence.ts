import type { Presence } from '@fourfold/protocol';

import type { Env } from './env.js';
import type { PlayingBody } from './room.js';
import { findRoom } from './rooms.js';

export const ONLINE_MS = 90_000;

export const SIGN_EVERY_MS = 60_000;

export const VISIBLE_HEADER = 'X-Fourfold-Visible';

export async function signOfLife(db: D1Database, playerId: string, now: number): Promise<void> {
  await db
    .prepare(
      `UPDATE players SET seen_at = ?2
       WHERE id = ?1 AND show_online = 1 AND (seen_at IS NULL OR seen_at <= ?3)`,
    )
    .bind(playerId, now, now - SIGN_EVERY_MS)
    .run();
}

export async function setShowOnline(
  db: D1Database,
  playerId: string,
  on: boolean,
): Promise<boolean> {
  const { meta } = await db
    .prepare(`UPDATE players SET show_online = ?2, seen_at = iif(?2, seen_at, NULL) WHERE id = ?1`)
    .bind(playerId, on ? 1 : 0)
    .run();
  return meta.changes > 0;
}

async function playing(env: Env, gameId: string, playerId: string): Promise<boolean> {
  try {
    const body: PlayingBody = { playerId };
    const response = await findRoom(env, gameId)?.fetch('https://room/playing', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return response?.ok === true;
  } catch (error) {
    console.error('could not ask the room', error);
    return false;
  }
}

export async function friendPresence(
  env: Env,
  playerId: string,
  now: number,
): Promise<Map<string, Presence>> {
  const { results } = await env.DB.prepare(
    `SELECT friendships.id, players.id AS friendId, open_games.game_id AS gameId
     FROM friendships
     JOIN players ON players.id =
       iif(friendships.asker_id = ?1, friendships.asked_id, friendships.asker_id)
     LEFT JOIN open_games ON open_games.player_id = players.id AND open_games.pace = 'live'
     WHERE (friendships.asker_id = ?1 OR friendships.asked_id = ?1)
       AND friendships.state = 'friends'
       AND players.show_online = 1 AND players.seen_at > ?2`,
  )
    .bind(playerId, now - ONLINE_MS)
    .all<{ id: string; friendId: string; gameId: string | null }>();
  const states = new Map<string, Presence>(results.map(({ id }) => [id, 'online']));
  await Promise.all(
    results.map(async ({ id, friendId, gameId }) => {
      if (gameId !== null && (await playing(env, gameId, friendId))) states.set(id, 'in-game');
    }),
  );
  return states;
}
