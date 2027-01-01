import type { SearchReply } from '@fourfold/protocol';

import { SEARCH_TTL_MS } from './clock.js';
import type { Env } from './env.js';
import { forgetOpening, keepOpening, openMatch, wakeMatchmaker } from './matchmaker.js';
import type { Player } from './players.js';
import { STRUCK_WAIT_MS, isStruck, startSearch, stopSearch } from './searches.js';

const unavailable = () => Response.json({ error: 'unavailable' }, { status: 503 });

const waiting = (askedAt: number) =>
  Response.json({ state: 'waiting', endsAt: askedAt + SEARCH_TTL_MS } satisfies SearchReply, {
    status: 202,
  });

export function postSearch(
  env: Env,
  player: Player,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
): Promise<Response> {
  const work = searchFor(env, player);
  // A client that leaves cancels the request: the match and its room must not stop half way.
  ctx.waitUntil(work);
  return work;
}

async function searchFor(env: Env, player: Player): Promise<Response> {
  const id = env.GAME_ROOM.newUniqueId();
  const gameId = id.toString();
  let result: Awaited<ReturnType<typeof startSearch>>;
  try {
    const struck = await isStruck(env.DB, player.id);
    await keepOpening(env, gameId);
    result = await startSearch(env.DB, player.id, { struck, gameId }, Date.now());
  } catch (error) {
    console.error('could not search', error);
    return unavailable();
  }
  if (result !== 'too-many-games' && 'matched' in result) {
    const outcome = await openMatch(env, id, result.matched, player.id);
    if (outcome !== 'lost') await forgetOpening(env, gameId);
    if (outcome === 'opened') {
      return Response.json({ state: 'matched', gameId } satisfies SearchReply, { status: 201 });
    }
    const mine = result.matched.find(({ playerId }) => playerId === player.id)!;
    return outcome === 'waiting' ? waiting(mine.askedAt) : unavailable();
  }
  await forgetOpening(env, gameId);
  if (result === 'too-many-games') {
    return Response.json({ error: result }, { status: 409 });
  }
  const { askedAt, struck } = result.waiting;
  if (struck) await wakeMatchmaker(env, askedAt + STRUCK_WAIT_MS);
  return waiting(askedAt);
}

export async function deleteSearch(env: Env, player: Player): Promise<Response> {
  return (await stopSearch(env.DB, player.id, Date.now()))
    ? new Response(null, { status: 204 })
    : new Response('Not found', { status: 404 });
}
