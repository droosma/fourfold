import { env } from 'cloudflare:workers';

import { findOrCreatePlayer } from '../src/players.js';
import { createSession } from '../src/sessions.js';

export const ORIGIN = 'https://fourfold.test';

export async function signIn(seenAt = Date.now()) {
  const identity = { provider: 'dev', subject: crypto.randomUUID() } as const;
  const player = await findOrCreatePlayer(env.DB, identity, 'Mira');
  const { setCookie } = await createSession(env.DB, player.id, seenAt);
  return { identity, player, cookie: setCookie.split(';')[0] as string };
}
