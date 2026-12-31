import { waitUntil } from 'cloudflare:workers';
import type { FriendAsked, FriendState, MyFriends } from '@fourfold/protocol';

import type { Env } from './env.js';
import { acceptFriend, askFriend, friendStatus, listFriends, removeFriend } from './friends.js';
import { savedOpponent } from './games.js';
import { type Player, getPlayer } from './players.js';
import { friendPresence } from './presence.js';
import { notify } from './push.js';
import type { OpponentBody } from './room.js';
import { findRoom } from './rooms.js';

const notFound = () => new Response('Not found', { status: 404 });

export async function opponentOf(
  env: Env,
  gameId: string,
  playerId: string,
): Promise<string | null | undefined> {
  const saved = await savedOpponent(env.DB, gameId, playerId);
  if (saved !== undefined) return saved;
  const room = findRoom(env, gameId);
  if (!room) return undefined;
  const body: OpponentBody = { playerId };
  const response = await room.fetch('https://room/opponent', {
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
  const result = await askFriend(env.DB, player.id, opponentId, Date.now(), (friendshipId) => {
    const notice = { kind: 'friend-request', from: player.name, friendshipId } as const;
    waitUntil(notify(env, opponentId, notice));
  });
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
  const [{ friends, requests }, states] = await Promise.all([
    listFriends(env.DB, player.id),
    friendPresence(env, player.id, Date.now()),
  ]);
  const marked = friends.map((friend) => {
    const presence = states.get(friend.id);
    return presence ? { ...friend, presence } : friend;
  });
  marked.sort((a, b) => Number(states.has(b.id)) - Number(states.has(a.id)));
  return Response.json({ friends: marked, requests } satisfies MyFriends, {
    headers: { 'Cache-Control': 'no-store' },
  });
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
