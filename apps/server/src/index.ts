import { devSignInAllowed, playerOf, sameOrigin } from './auth.js';
import type { Env } from './env.js';
import { finishGoogle, startGoogle } from './google.js';
import { getHealth } from './health.js';
import { endSession } from './sessions.js';

async function signOut(request: Request, env: Env): Promise<Response> {
  if ((await playerOf(request, env)) === null) {
    return new Response('Unauthorized', { status: 401 });
  }
  if (!sameOrigin(request, env)) {
    return new Response('Forbidden', { status: 403 });
  }
  const { setCookie } = await endSession(env.DB, request);
  return new Response(null, { status: 204, headers: { 'Set-Cookie': setCookie } });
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
      return signOut(request, env);
    }
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
