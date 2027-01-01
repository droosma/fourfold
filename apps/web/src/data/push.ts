import { PushConfig } from '@fourfold/protocol';
import { useCallback, useEffect, useState } from 'react';
import { iphoneBrowser, standalone } from '../pwa/install';
import { apiFetch } from './api';

const PLAYER_KEY = 'fourfold.push';
const noTurnsKey = (playerId: string) => `fourfold.push.noturns.${playerId}`;

export type PushState = 'hidden' | 'iphone' | 'blocked' | 'off' | 'on';

const unstored = new Map<string, string | null>();

export function recall(key: string): string | null {
  const kept = unstored.get(key);
  if (kept !== undefined) return kept;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function keep(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    unstored.delete(key);
  } catch {
    unstored.set(key, value);
  }
}

const supported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  return supported() ? navigator.serviceWorker.getRegistration() : undefined;
}

async function subscription(): Promise<PushSubscription | null> {
  return (await (await registration())?.pushManager.getSubscription()) ?? null;
}

async function publicKey(): Promise<string | null> {
  const response = await apiFetch('/api/push');
  if (!response.ok) throw new Error(`/api/push answered HTTP ${response.status}`);
  return PushConfig.parse(await response.json()).publicKey;
}

const bytes = (base64url: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(base64url.replaceAll('-', '+').replaceAll('_', '/')), (char) =>
    char.charCodeAt(0),
  );

function madeFor(current: PushSubscription, key: string): boolean {
  const used = current.options.applicationServerKey;
  return used !== null && new Uint8Array(used).join() === bytes(key).join();
}

const wantsTurns = (playerId: string) => recall(noTurnsKey(playerId)) === null;

export const forgetNoTurns = (playerId: string) => keep(noTurnsKey(playerId), null);

async function call(method: 'PUT' | 'DELETE', body: unknown): Promise<void> {
  const response = await apiFetch('/api/me/push', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`/api/me/push answered HTTP ${response.status}`);
}

const put = (made: PushSubscription, turns: boolean) => call('PUT', { ...made.toJSON(), turns });

type Loaded = { state: PushState; key: string };

const HIDDEN: Loaded = { state: 'hidden', key: '' };

async function load(playerId: string): Promise<Loaded> {
  const iphone = !supported() && iphoneBrowser() && !standalone();
  if (!iphone && !(await registration())) return HIDDEN;
  const key = await publicKey();
  if (key === null) return HIDDEN;
  if (iphone) return { state: 'iphone', key };
  if (Notification.permission === 'denied') return { state: 'blocked', key };
  const current = await subscription();
  const on =
    current !== null &&
    Notification.permission === 'granted' &&
    recall(PLAYER_KEY) === playerId &&
    madeFor(current, key);
  return { state: on ? 'on' : 'off', key };
}

/** Call from a tap only: a browser allows the permission question only right after it. */
async function subscribe(key: string, playerId: string): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const worker = await registration();
  if (!worker) throw new Error('no service worker');
  const old = await worker.pushManager.getSubscription();
  if (old && !madeFor(old, key)) await old.unsubscribe();
  const made = await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: bytes(key),
  });
  await put(made, wantsTurns(playerId));
  keep(PLAYER_KEY, playerId);
  return 'on';
}

let synced: string | null = null;

/** Never rejects. It does not call the server: a sign-out and a deleted account remove the device there. */
export async function dropSubscription(): Promise<void> {
  synced = null;
  keep(PLAYER_KEY, null);
  try {
    await (await subscription())?.unsubscribe();
  } catch (error) {
    console.warn('Could not end the notifications of this browser', error);
  }
}

/** Stores the device again, so that it belongs to the current session. */
export async function syncSubscription(playerId: string): Promise<void> {
  const owner = recall(PLAYER_KEY);
  if (owner === null || synced === playerId) return;
  if (owner !== playerId) return dropSubscription();
  synced = playerId;
  try {
    const current = await subscription();
    if (current && Notification.permission === 'granted') {
      const key = await publicKey();
      if (key !== null && madeFor(current, key)) await put(current, wantsTurns(playerId));
    }
  } catch (error) {
    synced = null;
    console.warn('Could not keep the notifications on', error);
  }
}

export async function closeGameNotifications(gameId: string): Promise<void> {
  try {
    const worker = await registration();
    if (!worker) return;
    const tags = [`turn:${gameId}`, `invite:${gameId}`, `rematch:${gameId}`, `match:${gameId}`];
    for (const shown of await worker.getNotifications()) {
      if (tags.includes(shown.tag)) shown.close();
    }
  } catch (error) {
    console.warn('Could not close the notification', error);
  }
}

export function usePush(playerId: string): {
  state: PushState;
  turns: boolean;
  turnOn(): Promise<void>;
  turnOff(): Promise<void>;
  setTurns(on: boolean): Promise<void>;
} {
  const [loaded, setLoaded] = useState(HIDDEN);

  useEffect(() => {
    let current = true;
    load(playerId).then(
      (result) => {
        if (current) setLoaded(result);
      },
      (error: unknown) => console.warn('Could not read the notification setting', error),
    );
    return () => {
      current = false;
    };
  }, [playerId]);

  const show = useCallback((state: PushState) => setLoaded((last) => ({ ...last, state })), []);

  const turnOn = async () => show(await subscribe(loaded.key, playerId));

  const turnOff = async () => {
    const current = await subscription();
    if (current) await call('DELETE', { endpoint: current.endpoint });
    await dropSubscription();
    show('off');
  };

  const setTurns = async (on: boolean) => {
    const current = await subscription();
    if (!current) return show('off');
    await put(current, on);
    if (on) forgetNoTurns(playerId);
    else keep(noTurnsKey(playerId), '1');
    show('on');
  };

  return { state: loaded.state, turns: wantsTurns(playerId), turnOn, turnOff, setTurns };
}
