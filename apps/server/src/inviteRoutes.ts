import type { Env } from './env.js';
import type { Player } from './players.js';
import type { AcceptInviteBody, EndInviteBody } from './room.js';

async function askRoom(env: Env, gameId: string, path: string, body: unknown): Promise<Response> {
  let id: DurableObjectId;
  try {
    id = env.GAME_ROOM.idFromString(gameId);
  } catch {
    return new Response('Not found', { status: 404 });
  }
  const response = await env.GAME_ROOM.get(id).fetch(`https://room/${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  // A copy: the headers of a fetched response cannot take the renewed cookie.
  return new Response(response.body, response);
}

export function acceptInvite(env: Env, gameId: string, { id, name }: Player): Promise<Response> {
  const body: AcceptInviteBody = { playerId: id, name };
  return askRoom(env, gameId, 'accept-invite', body);
}

export function endInvite(env: Env, gameId: string, { id }: Player): Promise<Response> {
  const body: EndInviteBody = { playerId: id };
  return askRoom(env, gameId, 'end-invite', body);
}
