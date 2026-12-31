import type { Pace, PushMessage, PushSubscriptionBody } from '@fourfold/protocol';

import { REMIND_BEFORE_MS, inviteEndsAt, rematchTtlMs, turnMs } from './clock.js';
import type { Env } from './env.js';
import { type VapidKeys, encryptMessage, fromBase64url, vapidAuthorization } from './webPush.js';

export const MAX_SUBSCRIPTIONS = 10;
export const PUSH_TIMEOUT_MS = 10_000;
const FRIEND_TTL_MS = 28 * 24 * 60 * 60 * 1000;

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
  site: string,
  now: number,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT OR REPLACE INTO push_subscriptions
         (endpoint, player_id, p256dh, auth, turns, session, site, created_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
         WHERE ?6 IS NULL OR EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?6)`,
      )
      .bind(endpoint, playerId, keys.p256dh, keys.auth, turns ? 1 : 0, session, site, now),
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

export type Notice =
  | {
      kind: 'turn' | 'reminder' | 'invite' | 'rematch' | 'match';
      from: string;
      gameId: string;
      pace: Pace;
    }
  | { kind: 'friend-request' | 'friend'; from: string; friendshipId: string };

function messageOf(notice: Notice): { message: PushMessage; ttlMs: number } {
  const { kind, from } = notice;
  if (!('gameId' in notice)) {
    const body = kind === 'friend' ? `${from} is now your friend` : `${from} wants to be friends`;
    return { message: { body, tag: `${kind}:${notice.friendshipId}` }, ttlMs: FRIEND_TTL_MS };
  }
  const { gameId, pace } = notice;
  const anytime = pace === 'relaxed' ? ' · Anytime' : '';
  if (kind === 'invite' || kind === 'rematch') {
    const body = kind === 'invite' ? `${from} invites you to a game` : `${from} wants a rematch`;
    const ttlMs = kind === 'invite' ? inviteEndsAt(pace, 0) : rematchTtlMs(pace);
    return { message: { body: `${body}${anytime}`, tag: `${kind}:${gameId}` }, ttlMs };
  }
  if (kind === 'match') {
    const body = `Opponent found: a game against ${from}${anytime}`;
    return { message: { body, tag: `match:${gameId}` }, ttlMs: turnMs(pace) };
  }
  const left = kind === 'reminder' ? ': less than 12 hours left' : '';
  const ttlMs = kind === 'reminder' ? REMIND_BEFORE_MS : turnMs(pace);
  return { message: { body: `Your turn against ${from}${left}`, tag: `turn:${gameId}` }, ttlMs };
}

type Device = { endpoint: string; p256dh: string; auth: string; site: string };

async function send(
  env: Env,
  { endpoint, p256dh, auth, site }: Device,
  text: string,
  ttlMs: number,
): Promise<void> {
  const keys = vapidKeys(env, site);
  if (keys === null || !allowedEndpoint(endpoint)) return;
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: await vapidAuthorization(endpoint, keys, Date.now()),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(ttlMs / 1000),
        Urgency: 'high',
      },
      body: await encryptMessage(text, { p256dh, auth }),
      // A redirect could lead anywhere.
      redirect: 'manual',
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    });
    await response.body?.cancel();
    if (response.status === 404 || response.status === 410) {
      await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?')
        .bind(endpoint)
        .run();
    } else if (!response.ok) {
      console.warn(`a push service answered ${response.status}`);
    }
  } catch (error) {
    // Only the name: the message of a failed fetch can hold the address.
    console.warn(`could not send a notification: ${(error as Error).name}`);
  }
}

/** Never rejects. Do not await it on the way to a reply: a push service can be slow. */
export async function notify(env: Env, playerId: string, notice: Notice): Promise<void> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return;
  try {
    const turn = notice.kind === 'turn' || notice.kind === 'reminder';
    const { results } = await env.DB.prepare(
      `SELECT endpoint, p256dh, auth, site FROM push_subscriptions
       WHERE player_id = ? AND (turns = 1 OR ? = 0)`,
    )
      .bind(playerId, turn ? 1 : 0)
      .all<Device>();
    const { message, ttlMs } = messageOf(notice);
    const text = JSON.stringify(message);
    await Promise.all(results.map((device) => send(env, device, text, ttlMs)));
  } catch (error) {
    console.error('could not send the notifications', error);
  }
}
