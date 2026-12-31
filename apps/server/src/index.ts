import { devSignInAllowed, playerOf, sameOrigin } from './auth.js';
import type { Env } from './env.js';
import { finishGoogle, startGoogle } from './google.js';
import { getHealth } from './health.js';
import { deleteMe, getMe, patchMe, signOut } from './me.js';
import type { Player } from './players.js';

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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname === '/api/health') {
      return getHealth(env);
    }
    if (request.method === 'GET' && pathname === '/api/auth/config') {
      return Response.json({ dev: devSignInAllowed(request, env) });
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
      return forPlayer(request, env, (player) => deleteMe(request, env, player));
    }
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
