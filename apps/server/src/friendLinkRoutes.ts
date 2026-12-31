import { waitUntil } from 'cloudflare:workers';
import {
  FriendLinkCode,
  type FriendLinkId,
  FriendLinkName,
  type FriendLinkView,
  type MyFriendLinks,
} from '@fourfold/protocol';

import { isBlockedPair } from './blocks.js';
import type { Env } from './env.js';
import {
  extendFriendLink,
  findFriendLink,
  listFriendLinks,
  makeFriendLink,
  ownFriendLinkId,
  renameFriendLink,
  stopFriendLink,
  stopFriendLinks,
} from './friendLinks.js';
import { areFriends, befriendByLink, friendLimit, friendshipIdOf } from './friends.js';
import type { Player } from './players.js';
import { notify } from './push.js';

const uncached = (body: unknown) =>
  Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
const refused = (status: number, body: object) => Response.json(body, { status });

const done = () => new Response(null, { status: 204 });
const notFound = () => new Response('Not found', { status: 404 });
const badRequest = () => new Response('Bad request', { status: 400 });

export async function getFriendLinks(env: Env, player: Player): Promise<Response> {
  const links = await listFriendLinks(env.DB, player.id, Date.now());
  return uncached({ links } satisfies MyFriendLinks);
}

export async function postFriendLink(env: Env, player: Player): Promise<Response> {
  const link = await makeFriendLink(env.DB, player.id, Date.now());
  return link === 'too-many' ? refused(409, { error: 'too-many-links' }) : uncached(link);
}

export async function deleteFriendLinks(env: Env, player: Player): Promise<Response> {
  await stopFriendLinks(env.DB, player.id);
  return done();
}

export async function postOwnFriendLink(
  request: Request,
  env: Env,
  player: Player,
): Promise<Response> {
  const body = FriendLinkCode.safeParse(await request.json().catch(() => undefined));
  if (!body.success) return badRequest();
  const id = await ownFriendLinkId(env.DB, player.id, body.data.code, Date.now());
  return id === null ? notFound() : uncached({ id } satisfies FriendLinkId);
}

export async function patchFriendLink(
  request: Request,
  env: Env,
  player: Player,
  id: string,
): Promise<Response> {
  const body = FriendLinkName.safeParse(await request.json().catch(() => undefined));
  if (!body.success) return badRequest();
  const name = body.data.name || null;
  return (await renameFriendLink(env.DB, player.id, id, name, Date.now())) ? done() : notFound();
}

export async function postFriendLinkExtend(
  env: Env,
  player: Player,
  id: string,
): Promise<Response> {
  return (await extendFriendLink(env.DB, player.id, id, Date.now())) ? done() : notFound();
}

export async function deleteFriendLink(env: Env, player: Player, id: string): Promise<Response> {
  return (await stopFriendLink(env.DB, player.id, id)) ? done() : notFound();
}

async function linkOf(request: Request, env: Env, player: Player) {
  const body = FriendLinkCode.safeParse(await request.json().catch(() => undefined));
  if (!body.success) return new Response('Bad request', { status: 400 });
  const link = await findFriendLink(env.DB, player.id, body.data.code, Date.now());
  if (link === 'limited') return refused(429, { error: 'too-many-tries' });
  if (link === 'not-found') return notFound();
  return (await isBlockedPair(env.DB, link.ownerId, player.id)) ? notFound() : link;
}

export async function openFriendLink(
  request: Request,
  env: Env,
  player: Player,
): Promise<Response> {
  const link = await linkOf(request, env, player);
  if (link instanceof Response) return link;
  const { ownerId, name } = link;
  if (ownerId === player.id) return uncached({ state: 'own' } satisfies FriendLinkView);
  if (await areFriends(env.DB, player.id, ownerId)) {
    return uncached({ state: 'friends', name } satisfies FriendLinkView);
  }
  const limit = await friendLimit(env.DB, player.id, ownerId);
  const view: FriendLinkView = limit
    ? { state: 'full', name, player: limit.player }
    : { state: 'ask', name };
  return uncached(view);
}

export async function acceptFriendLink(
  request: Request,
  env: Env,
  player: Player,
): Promise<Response> {
  const link = await linkOf(request, env, player);
  if (link instanceof Response) return link;
  const { ownerId, codeHash } = link;
  if (ownerId === player.id) return refused(409, { error: 'own-link' });
  const result = await befriendByLink(env.DB, ownerId, player.id, codeHash, Date.now());
  if (result === 'gone') return new Response('Not found', { status: 404 });
  if (result === 'already-friends') return refused(409, { error: result });
  if (result !== null) return refused(409, result);
  const friendshipId = await friendshipIdOf(env.DB, ownerId, player.id);
  if (friendshipId !== null) {
    waitUntil(notify(env, ownerId, { kind: 'friend', from: player.name, friendshipId }));
  }
  return new Response(null, { status: 204 });
}
