import { BlockRequest, type MyBlocks } from '@fourfold/protocol';

import { addBlock, listBlocks, removeBlock, removeBlockById } from './blocks.js';
import type { Env } from './env.js';
import { opponentOf } from './friendRoutes.js';
import { gameInviteOfPair } from './gameInvites.js';
import { endInvite } from './inviteRoutes.js';
import { wakeMatchmaker } from './matchmaker.js';
import { type Player, getPlayer } from './players.js';

const done = () => new Response(null, { status: 204 });
const notFound = () => new Response('Not found', { status: 404 });

export async function changeBlock(
  request: Request,
  env: Env,
  player: Player,
  block: boolean,
): Promise<Response> {
  const body = BlockRequest.safeParse(await request.json().catch(() => undefined));
  if (!body.success) return new Response('Bad request', { status: 400 });
  const opponentId = await opponentOf(env, body.data.gameId, player.id);
  if (opponentId === undefined) return notFound();
  if (opponentId === null || !(await getPlayer(env.DB, opponentId))) {
    return Response.json({ error: 'player-gone' }, { status: 409 });
  }
  if (!block) {
    await removeBlock(env.DB, player.id, opponentId);
    await wakeMatchmaker(env, Date.now());
    return done();
  }
  const added = await addBlock(env.DB, player.id, opponentId, Date.now());
  if (added !== 'added') return Response.json({ error: added }, { status: 409 });
  const invited = await gameInviteOfPair(env.DB, player.id, opponentId);
  if (invited !== null) await endInvite(env, invited, player);
  return done();
}

export async function getMyBlocks(env: Env, player: Player): Promise<Response> {
  const blocks = await listBlocks(env.DB, player.id);
  return Response.json({ blocks } satisfies MyBlocks, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function deleteBlock(env: Env, id: string, player: Player): Promise<Response> {
  if (!(await removeBlockById(env.DB, player.id, id))) return notFound();
  await wakeMatchmaker(env, Date.now());
  return done();
}
