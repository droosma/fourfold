import type { FriendAsked, FriendState, MyFriends } from '@fourfold/protocol';

import type { Env } from './env.js';
import { acceptFriend, askFriend, friendStatus, listFriends, removeFriend } from './friends.js';
import { savedOpponent } from './games.js';
import { type Player, getPlayer } from './players.js';
import type { OpponentBody } from './room.js';

const notFound = () => new Response('Not found', { status: 404 });

export async function opponentOf(
  env: Env,
  gameId: string,
  playerId: string,
): Promise<string | null | undefined> {
  const saved = await savedOpponent(env.DB, gameId, playerId);
  if (saved !== undefined) return saved;
  let id: DurableObjectId;
  try {
    id = env.GAME_ROOM.idFromString(gameId);
  } catch {
    return undefined;
  }
  const body: OpponentBody = { playerId };
  const response = await env.GAME_ROOM.get(id).fetch('https://room/opponent', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return response.ok ? (await response.json<{ opponentId: string }>()).opponentId : undefined;
}

export async function postGameFriend(env: Env, gameId: string, player: Player): Promise<Response> {
  const opponentId = await opponentOf(env, gameId, player.id);
  if (opponentId === undefined) return notFound();
  if (opponentId === null || !(await getPlayer(env.DB, opponentId))) {
    return Response.json({ error: 'player-gone' }, { status: 409 });
  }
  const result = await askFriend(env.DB, player.id, opponentId, Date.now());
  if (result === 'blocked') return Response.json({ error: 'blocked' }, { status: 409 });
  return typeof result === 'string'
    ? Response.json({ friend: result } satisfies FriendAsked)
    : Response.json(result, { status: 409 });
}

export async function getGameFriend(env: Env, gameId: string, player: Player): Promise<Response> {
  const opponentId = await opponentOf(env, gameId, player.id);
  if (!opponentId || !(await getPlayer(env.DB, opponentId))) return notFound();
  const friend = await friendStatus(env.DB, player.id, opponentId);
  return Response.json({ friend } satisfies FriendState);
}

export async function getMyFriends(env: Env, player: Player): Promise<Response> {
  const friends: MyFriends = await listFriends(env.DB, player.id);
  return Response.json(friends, { headers: { 'Cache-Control': 'no-store' } });
}

export async function answerFriend(
  env: Env,
  id: string,
  player: Player,
  accept: boolean,
): Promise<Response> {
  const done = new Response(null, { status: 204 });
  if (!accept) {
    return (await removeFriend(env.DB, id, player.id)) ? done : notFound();
  }
  const refused = await acceptFriend(env.DB, id, player.id);
  if (refused === 'not-found') return notFound();
  return refused ? Response.json(refused, { status: 409 }) : done;
}
