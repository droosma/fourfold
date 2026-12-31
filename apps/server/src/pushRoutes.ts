import { type PushConfig, PushSubscriptionBody, PushUnsubscribeBody } from '@fourfold/protocol';

import { appOrigin } from './auth.js';
import type { Env } from './env.js';
import type { Player } from './players.js';
import {
  addSubscription,
  allowedEndpoint,
  removeSubscription,
  validKeys,
  vapidKeys,
} from './push.js';
import { sessionHash } from './sessions.js';

const badRequest = () => new Response('Bad request', { status: 400 });
const done = () => new Response(null, { status: 204 });

const serverKeys = (request: Request, env: Env) => vapidKeys(env, appOrigin(request, env));

export function getPushConfig(request: Request, env: Env): Response {
  const publicKey = serverKeys(request, env)?.publicKey ?? null;
  return Response.json({ publicKey } satisfies PushConfig);
}

export async function putPush(request: Request, env: Env, player: Player): Promise<Response> {
  if (serverKeys(request, env) === null) {
    return Response.json({ error: 'no-notifications' }, { status: 409 });
  }
  const body = PushSubscriptionBody.safeParse(await request.json().catch(() => undefined));
  if (!body.success || !allowedEndpoint(body.data.endpoint) || !validKeys(body.data.keys)) {
    return badRequest();
  }
  const session = await sessionHash(request);
  const site = appOrigin(request, env);
  await addSubscription(env.DB, player.id, body.data, session, site, Date.now());
  return done();
}

export async function deletePush(request: Request, env: Env, player: Player): Promise<Response> {
  const body = PushUnsubscribeBody.safeParse(await request.json().catch(() => undefined));
  if (!body.success) return badRequest();
  await removeSubscription(env.DB, player.id, body.data.endpoint);
  return done();
}
