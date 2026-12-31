import type { Env } from './env.js';
import { getHealth } from './health.js';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname === '/api/health') {
      return getHealth(env);
    }
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
