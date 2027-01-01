import { waitUntil } from 'cloudflare:workers';
import { type AlreadyInvited, type AuthConfig, NewGame } from '@fourfold/protocol';

import { devSignInAllowed, playerOf, sameOrigin } from './auth.js';
import { changeBlock, deleteBlock, getMyBlocks } from './blockRoutes.js';
import { inviteEndsAt } from './clock.js';
import type { Env } from './env.js';
import {
  acceptFriendLink,
  deleteFriendLink,
  deleteFriendLinks,
  getFriendLinks,
  openFriendLink,
  patchFriendLink,
  postFriendLink,
  postFriendLinkExtend,
  postOwnFriendLink,
} from './friendLinkRoutes.js';
import { answerFriend, getGameFriend, getMyFriends, postGameFriend } from './friendRoutes.js';
import { friendById } from './friends.js';
import { addGameInvite, removeGameInvite } from './gameInvites.js';
import { finishGoogle, googleSetUp, startGoogle } from './google.js';
import { getHealth } from './health.js';
import { acceptInvite, endInvite } from './inviteRoutes.js';
import { deleteMe, getMe, getMyGames, getMyStats, patchMe, signOut } from './me.js';
import { liveMatchmakerOf } from './matchmaker.js';
import { claimOpenGame, removeOpenGame } from './openGames.js';
import type { Player } from './players.js';
import { notify } from './push.js';
import { deletePush, getPushConfig, putPush } from './pushRoutes.js';
import type { AnswerRematchBody, InitBody } from './room.js';
import { findRoom } from './rooms.js';
import { deleteSearch, postSearch } from './searchRoutes.js';

export { Matchmaker } from './matchmaker.js';
export { GameRoom } from './room.js';

async function forPlayer(
  request: Request,
  env: Env,
  answer: (player: Player) => Response | Promise<Response>,
): Promise<Response> {
  const auth = await playerOf(request, env);
  if (auth === null) {
    return new Response('Unauthorized', { status: 401 });
  }
  if (request.method !== 'GET' && !sameOrigin(request, env)) {
    return new Response('Forbidden', { status: 403 });
  }
  const response = await answer(auth.player);
  if (auth.setCookie !== undefined && !response.headers.has('Set-Cookie')) {
    response.headers.append('Set-Cookie', auth.setCookie);
  }
  return response;
}

async function newGameOf(request: Request) {
  const text = await request.text();
  try {
    return NewGame.safeParse(text === '' ? {} : JSON.parse(text));
  } catch {
    return NewGame.safeParse(undefined);
  }
}

const unavailable = () => Response.json({ error: 'unavailable' }, { status: 503 });

async function forgetNewGame(env: Env, gameId: string): Promise<void> {
  try {
    await removeOpenGame(env.DB, gameId);
    await removeGameInvite(env.DB, gameId);
  } catch (error) {
    console.error('could not remove the new game', error);
  }
}

async function createGame(request: Request, env: Env, player: Player): Promise<Response> {
  const body = await newGameOf(request);
  if (!body.success) {
    return new Response('Bad request', { status: 400 });
  }
  const { pace, friendshipId } = body.data;
  let invitedId: string | null = null;
  if (friendshipId !== undefined) {
    invitedId = await friendById(env.DB, friendshipId, player.id);
    if (invitedId === null) {
      return Response.json({ error: 'not-a-friend' }, { status: 404 });
    }
  }
  const id = env.GAME_ROOM.newUniqueId();
  const gameId = id.toString();
  const askedAt = Date.now();
  try {
    if (!(await claimOpenGame(env.DB, gameId, player.id, askedAt, pace))) {
      return Response.json({ error: 'too-many-games' }, { status: 409 });
    }
  } catch (error) {
    console.error('could not add the open game', error);
    return unavailable();
  }
  if (invitedId !== null) {
    let openInvite: string | null;
    try {
      openInvite = await addGameInvite(env.DB, {
        gameId,
        askerId: player.id,
        askedId: invitedId,
        pace,
        askedAt,
        expiresAt: inviteEndsAt(pace, askedAt),
      });
    } catch (error) {
      console.error('could not add the invite', error);
      await forgetNewGame(env, gameId);
      return unavailable();
    }
    if (openInvite !== null) {
      await forgetNewGame(env, gameId);
      const refused: AlreadyInvited = { error: 'already-invited', gameId: openInvite };
      return Response.json(refused, { status: 409 });
    }
  }
  const init: InitBody = {
    playerId: player.id,
    name: player.name,
    pace,
    ...(invitedId !== null && { invite: { playerId: invitedId, askedAt } }),
  };
  try {
    const response = await env.GAME_ROOM.get(id).fetch('https://room/init', {
      method: 'POST',
      body: JSON.stringify(init),
    });
    if (response.ok) {
      if (invitedId !== null) {
        const from = player.name;
        waitUntil(notify(env, invitedId, { kind: 'invite', from, gameId, pace }));
      }
      return Response.json({ gameId }, { status: 201 });
    }
    console.error('could not set up the room', response.status);
  } catch (error) {
    console.error('could not set up the room', error);
  }
  await forgetNewGame(env, gameId);
  return new Response('Could not create the game', { status: 500 });
}

async function answerRematch(
  env: Env,
  player: Player,
  gameId: string,
  accept: boolean,
): Promise<Response> {
  const room = findRoom(env, gameId);
  if (!room) {
    return new Response('Not found', { status: 404 });
  }
  const body: AnswerRematchBody = { playerId: player.id, accept };
  const response = await room.fetch('https://room/rematch', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return new Response(response.body, response);
}

async function openSocket(
  request: Request,
  env: Env,
  gameId: string,
  player: Player,
): Promise<Response> {
  const room = findRoom(env, gameId);
  if (!room) {
    return new Response('Not found', { status: 404 });
  }
  const headers = new Headers(request.headers);
  headers.set('X-Player-Id', player.id);
  // A header holds no text outside Latin-1.
  headers.set('X-Player-Name', encodeURIComponent(player.name));
  const { status, webSocket } = await room.fetch(new Request(request, { headers }));
  // A copy: the headers of a fetched response cannot take the renewed cookie.
  return new Response(null, { status, webSocket });
}

async function openSearch(request: Request, env: Env, player: Player): Promise<Response> {
  const headers = new Headers(request.headers);
  headers.set('X-Player-Id', player.id);
  const { status, webSocket } = await liveMatchmakerOf(env).fetch(
    new Request(request, { headers }),
  );
  return new Response(null, { status, webSocket });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname === '/api/health') {
      return getHealth(env);
    }
    if (request.method === 'GET' && pathname === '/api/auth/config') {
      const config: AuthConfig = {
        dev: devSignInAllowed(request, env),
        google: googleSetUp(env),
      };
      return Response.json(config);
    }
    if (request.method === 'GET' && pathname === '/api/push') {
      return getPushConfig(request, env);
    }
    if ((request.method === 'PUT' || request.method === 'DELETE') && pathname === '/api/me/push') {
      const change = request.method === 'PUT' ? putPush : deletePush;
      return forPlayer(request, env, (player) => change(request, env, player));
    }
    if (request.method === 'GET' && pathname === '/api/auth/google/start') {
      return startGoogle(request, env);
    }
    if (request.method === 'GET' && pathname === '/api/auth/google/callback') {
      return finishGoogle(request, env);
    }
    if (request.method === 'POST' && pathname === '/api/auth/signout') {
      return forPlayer(request, env, () => signOut(request, env));
    }
    if (request.method === 'GET' && pathname === '/api/me') {
      return forPlayer(request, env, getMe);
    }
    if (request.method === 'PATCH' && pathname === '/api/me') {
      return forPlayer(request, env, (player) => patchMe(request, env, player));
    }
    if (request.method === 'DELETE' && pathname === '/api/me') {
      return forPlayer(request, env, (player) => deleteMe(env, player));
    }
    if (request.method === 'GET' && pathname === '/api/me/games') {
      return forPlayer(request, env, (player) => getMyGames(request, env, player));
    }
    if (request.method === 'GET' && pathname === '/api/me/stats') {
      return forPlayer(request, env, (player) => getMyStats(env, player));
    }
    if (request.method === 'GET' && pathname === '/api/me/friends') {
      return forPlayer(request, env, (player) => getMyFriends(env, player));
    }
    const friendshipId = /^\/api\/me\/friends\/([^/]+)$/.exec(pathname)?.[1];
    if ((request.method === 'POST' || request.method === 'DELETE') && friendshipId !== undefined) {
      const accept = request.method === 'POST';
      return forPlayer(request, env, (player) => answerFriend(env, friendshipId, player, accept));
    }
    if (pathname === '/api/me/friend-links') {
      if (request.method === 'GET') {
        return forPlayer(request, env, (player) => getFriendLinks(env, player));
      }
      if (request.method === 'POST') {
        return forPlayer(request, env, (player) => postFriendLink(env, player));
      }
      if (request.method === 'DELETE') {
        return forPlayer(request, env, (player) => deleteFriendLinks(env, player));
      }
    }
    if (request.method === 'POST' && pathname === '/api/me/friend-links/own') {
      return forPlayer(request, env, (player) => postOwnFriendLink(request, env, player));
    }
    const linkId = /^\/api\/me\/friend-links\/([^/]+)$/.exec(pathname)?.[1];
    if (request.method === 'PATCH' && linkId !== undefined) {
      return forPlayer(request, env, (player) => patchFriendLink(request, env, player, linkId));
    }
    if (request.method === 'DELETE' && linkId !== undefined) {
      return forPlayer(request, env, (player) => deleteFriendLink(env, player, linkId));
    }
    const extendOf = /^\/api\/me\/friend-links\/([^/]+)\/extend$/.exec(pathname)?.[1];
    if (request.method === 'POST' && extendOf !== undefined) {
      return forPlayer(request, env, (player) => postFriendLinkExtend(env, player, extendOf));
    }
    if (request.method === 'POST' && pathname === '/api/friend-link/open') {
      return forPlayer(request, env, (player) => openFriendLink(request, env, player));
    }
    if (request.method === 'POST' && pathname === '/api/friend-link/accept') {
      return forPlayer(request, env, (player) => acceptFriendLink(request, env, player));
    }
    if (
      (request.method === 'POST' || request.method === 'DELETE') &&
      pathname === '/api/me/blocks'
    ) {
      const block = request.method === 'POST';
      return forPlayer(request, env, (player) => changeBlock(request, env, player, block));
    }
    if (request.method === 'GET' && pathname === '/api/me/blocks') {
      return forPlayer(request, env, (player) => getMyBlocks(env, player));
    }
    const blockId = /^\/api\/me\/blocks\/([^/]+)$/.exec(pathname)?.[1];
    if (request.method === 'DELETE' && blockId !== undefined) {
      return forPlayer(request, env, (player) => deleteBlock(env, blockId, player));
    }
    const friendOf = /^\/api\/games\/([^/]+)\/friend$/.exec(pathname)?.[1];
    if (request.method === 'GET' && friendOf !== undefined) {
      return forPlayer(request, env, (player) => getGameFriend(env, friendOf, player));
    }
    if (request.method === 'POST' && friendOf !== undefined) {
      return forPlayer(request, env, (player) => postGameFriend(env, friendOf, player));
    }
    if (
      request.method === 'GET' &&
      pathname === '/api/search/live' &&
      request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
    ) {
      return forPlayer(request, env, (player) =>
        sameOrigin(request, env)
          ? openSearch(request, env, player)
          : new Response('Forbidden', { status: 403 }),
      );
    }
    if (request.method === 'POST' && pathname === '/api/search') {
      return forPlayer(request, env, (player) => postSearch(env, player, { waitUntil }));
    }
    if (request.method === 'DELETE' && pathname === '/api/search') {
      return forPlayer(request, env, (player) => deleteSearch(env, player));
    }
    if (request.method === 'POST' && pathname === '/api/games') {
      return forPlayer(request, env, (player) => createGame(request, env, player));
    }
    const inviteOf = /^\/api\/games\/([^/]+)\/invite$/.exec(pathname)?.[1];
    if ((request.method === 'POST' || request.method === 'DELETE') && inviteOf !== undefined) {
      const answer = request.method === 'POST' ? acceptInvite : endInvite;
      return forPlayer(request, env, (player) => answer(env, inviteOf, player));
    }
    const rematchOf = /^\/api\/games\/([^/]+)\/rematch$/.exec(pathname)?.[1];
    if ((request.method === 'POST' || request.method === 'DELETE') && rematchOf !== undefined) {
      const accept = request.method === 'POST';
      return forPlayer(request, env, (player) => answerRematch(env, player, rematchOf, accept));
    }
    const gameId = /^\/api\/games\/([^/]+)$/.exec(pathname)?.[1];
    if (
      request.method === 'GET' &&
      gameId !== undefined &&
      request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
    ) {
      return forPlayer(request, env, (player) =>
        sameOrigin(request, env)
          ? openSocket(request, env, gameId, player)
          : new Response('Forbidden', { status: 403 }),
      );
    }
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
