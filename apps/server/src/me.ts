import { type Me, type MyGames, PatchMe, VISIBLE_HEADER } from '@fourfold/protocol';

import type { Env } from './env.js';
import { listInviteItems, listInvitedGameIds } from './gameInvites.js';
import { listFinishedGames, readStatsCounts } from './games.js';
import { endInvite } from './inviteRoutes.js';
import { listOpenGames } from './openGames.js';
import { type Player, deletePlayer, renamePlayer } from './players.js';
import { setShowOnline, signOfLife } from './presence.js';
import { listRematchItems } from './rematchInvites.js';
import { listSearches } from './searches.js';
import { clearedSessionCookie, endSession } from './sessions.js';
import { statsOf } from './stats.js';

export function getMe({ id, name, nameChosen, createdAt, showOnline }: Player): Response {
  const me: Me = { id, name, nameChosen, createdAt, showOnline };
  return uncached(me);
}

const uncached = (body: unknown) =>
  Response.json(body, { headers: { 'Cache-Control': 'no-store' } });

export async function getMyGames(request: Request, env: Env, player: Player): Promise<Response> {
  if (request.headers.has(VISIBLE_HEADER)) {
    try {
      await signOfLife(env.DB, player.id, Date.now());
    } catch (error) {
      console.error('could not store the sign of life', error);
    }
  }
  const [open, finished, rematches, invites, searches] = await Promise.all([
    listOpenGames(env.DB, player.id, Date.now()),
    listFinishedGames(env.DB, player.id),
    listRematchItems(env.DB, player.id, Date.now()),
    listInviteItems(env.DB, player.id, Date.now()),
    listSearches(env.DB, player.id, Date.now()),
  ]);
  const games = { now: Date.now(), open, finished, rematches, invites, searches };
  return uncached(games satisfies MyGames);
}

export async function getMyStats(env: Env, player: Player): Promise<Response> {
  return uncached(statsOf(await readStatsCounts(env.DB, player.id)));
}

export async function patchMe(request: Request, env: Env, player: Player): Promise<Response> {
  const body = PatchMe.safeParse(await request.json().catch(() => undefined));
  if (!body.success) {
    return new Response('Bad request', { status: 400 });
  }
  if ('showOnline' in body.data) {
    const { showOnline } = body.data;
    const stored = await setShowOnline(env.DB, player.id, showOnline);
    return stored ? getMe({ ...player, showOnline }) : gone();
  }
  const renamed = await renamePlayer(env.DB, player.id, body.data.name);
  return renamed ? getMe(renamed) : gone();
}

const gone = () => new Response('Unauthorized', { status: 401 });

const signedOut = (setCookie: string) =>
  new Response(null, { status: 204, headers: { 'Set-Cookie': setCookie } });

export async function deleteMe(env: Env, player: Player): Promise<Response> {
  if ((await listOpenGames(env.DB, player.id, Date.now())).length === 0) {
    for (const gameId of await listInvitedGameIds(env.DB, player.id)) {
      await endInvite(env, gameId, player);
    }
  }
  if (!(await deletePlayer(env.DB, player.id, Date.now()))) {
    return Response.json({ error: 'open-games' }, { status: 409 });
  }
  return signedOut(clearedSessionCookie());
}

export async function signOut(request: Request, env: Env): Promise<Response> {
  const { setCookie } = await endSession(env.DB, request);
  return signedOut(setCookie);
}
