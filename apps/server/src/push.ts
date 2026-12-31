import type { PushSubscriptionBody } from '@fourfold/protocol';

import type { Env } from './env.js';
import { type VapidKeys, fromBase64url } from './webPush.js';

export const MAX_SUBSCRIPTIONS = 10;

export function vapidKeys(env: Env, contact: string): VapidKeys | null {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = env;
  return VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY
    ? { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY, contact }
    : null;
}

const PUSH_HOSTS = ['fcm.googleapis.com'];
const PUSH_DOMAINS = ['.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'];

export function allowedEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  const { protocol, hostname, port, username, password } = url;
  return (
    protocol === 'https:' &&
    port === '' &&
    username === '' &&
    password === '' &&
    (PUSH_HOSTS.includes(hostname) || PUSH_DOMAINS.some((domain) => hostname.endsWith(domain)))
  );
}

export function validKeys({ p256dh, auth }: PushSubscriptionBody['keys']): boolean {
  try {
    const point = fromBase64url(p256dh);
    return point.length === 65 && point[0] === 4 && fromBase64url(auth).length === 16;
  } catch {
    return false;
  }
}

export async function addSubscription(
  db: D1Database,
  playerId: string,
  { endpoint, keys, turns }: PushSubscriptionBody,
  session: string | null,
  now: number,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT OR REPLACE INTO push_subscriptions
         (endpoint, player_id, p256dh, auth, turns, session, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(endpoint, playerId, keys.p256dh, keys.auth, turns ? 1 : 0, session, now),
    db
      .prepare(
        `DELETE FROM push_subscriptions WHERE player_id = ?1 AND endpoint NOT IN
         (SELECT endpoint FROM push_subscriptions WHERE player_id = ?1
          ORDER BY created_at DESC, endpoint = ?2 DESC LIMIT ?3)`,
      )
      .bind(playerId, endpoint, MAX_SUBSCRIPTIONS),
  ]);
}

export async function removeSubscription(
  db: D1Database,
  playerId: string,
  endpoint: string,
): Promise<void> {
  await db
    .prepare('DELETE FROM push_subscriptions WHERE player_id = ? AND endpoint = ?')
    .bind(playerId, endpoint)
    .run();
}
