import type { Env } from './env.js';

export async function getHealth(env: Env): Promise<Response> {
  try {
    await env.DB.prepare('SELECT 1').first();
  } catch (error) {
    console.error('health: could not read the database', error);
    return Response.json({ ok: false, failed: 'database' }, { status: 503 });
  }
  return Response.json({ ok: true, version: env.CF_VERSION.id });
}
