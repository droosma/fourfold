import type { Env } from './env.js';
import { type Player, findOrCreatePlayer, getPlayer, renamePlayer } from './players.js';
import { readSession } from './sessions.js';

export function devSignInAllowed(request: Request, env: Env): boolean {
  const { hostname } = new URL(request.url);
  return env.DEV_SIGN_IN === 'true' && (hostname === 'localhost' || hostname === '127.0.0.1');
}

async function devPlayer(db: D1Database, name: string): Promise<Player | null> {
  const player = await findOrCreatePlayer(db, { provider: 'dev', subject: name }, name);
  return player.nameChosen ? player : renamePlayer(db, player.id, player.name);
}

export async function playerOf(
  request: Request,
  env: Env,
): Promise<{ player: Player; setCookie?: string } | null> {
  const devName = new URL(request.url).searchParams.get('dev');
  if (devName && devSignInAllowed(request, env)) {
    const player = await devPlayer(env.DB, devName);
    return player && { player };
  }
  const session = await readSession(env.DB, request, Date.now());
  if (session === null) {
    return null;
  }
  const player = await getPlayer(env.DB, session.playerId);
  return player && { player, setCookie: session.setCookie };
}

export const appOrigin = (request: Request, env: Env) =>
  env.APP_ORIGIN || new URL(request.url).origin;

export function sameOrigin(request: Request, env: Env): boolean {
  return request.headers.get('Origin') === appOrigin(request, env);
}
