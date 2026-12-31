import { FriendAsked, FriendLimit, FriendState, MyFriends } from '@fourfold/protocol';
import type { FriendItem, FriendStatus } from '@fourfold/protocol';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './api';
import { noteSignedIn } from './signedIn';
import { useOnReturn } from './useOnReturn';
import { useWhileVisible } from './useWhileVisible';

export type AcceptResult =
  | { ok: true }
  | { ok: false; reason: 'signed-out' | 'over' | 'failed' }
  | ({ ok: false; reason: 'limit' } & FriendLimit);

export type RemoveResult = 'removed' | 'signed-out' | 'failed';

export function limitText({ error, player }: FriendLimit, name: string): string {
  const what = error === 'too-many-friends' ? '100 friends' : '100 open requests';
  return player === 'you' ? `You already have ${what}.` : `${name} already has ${what}.`;
}

export type AskResult =
  | { ok: true; friend: FriendAsked['friend'] }
  | { ok: false; reason: 'signed-out' | 'player-gone' | 'blocked' | 'failed' }
  | ({ ok: false; reason: 'limit' } & FriendLimit);

const gamePathOf = (gameId: string) => `/api/games/${encodeURIComponent(gameId)}/friend`;

export async function friendStatus(gameId: string): Promise<FriendStatus> {
  try {
    const response = await apiFetch(gamePathOf(gameId));
    return response.ok ? FriendState.parse(await response.json()).friend : 'none';
  } catch {
    return 'none';
  }
}

export async function askFriend(gameId: string): Promise<AskResult> {
  try {
    const response = await apiFetch(gamePathOf(gameId), { method: 'POST' });
    if (response.status === 401) return { ok: false, reason: 'signed-out' };
    if (response.status === 409) {
      const body = (await response.json()) as { error?: unknown };
      if (body.error === 'player-gone' || body.error === 'blocked') {
        return { ok: false, reason: body.error };
      }
      return { ok: false, reason: 'limit', ...FriendLimit.parse(body) };
    }
    if (!response.ok) return { ok: false, reason: 'failed' };
    return { ok: true, friend: FriendAsked.parse(await response.json()).friend };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

const pathOf = (id: string) => `/api/me/friends/${encodeURIComponent(id)}`;

async function acceptFriend(id: string): Promise<AcceptResult> {
  try {
    const response = await apiFetch(pathOf(id), { method: 'POST' });
    if (response.status === 401) return { ok: false, reason: 'signed-out' };
    if (response.status === 404) return { ok: false, reason: 'over' };
    if (response.status === 409) {
      return { ok: false, reason: 'limit', ...FriendLimit.parse(await response.json()) };
    }
    return response.ok ? { ok: true } : { ok: false, reason: 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

async function removeFriend(id: string): Promise<RemoveResult> {
  try {
    const response = await apiFetch(pathOf(id), { method: 'DELETE' });
    if (response.status === 401) return 'signed-out';
    return response.ok || response.status === 404 ? 'removed' : 'failed';
  } catch {
    return 'failed';
  }
}

type Loaded = { lists: MyFriends | null; failed: boolean; signedOut?: boolean };

async function loadFriends(): Promise<Loaded> {
  try {
    const response = await apiFetch('/api/me/friends');
    if (response.status === 401) {
      noteSignedIn(false);
      return { lists: null, failed: true, signedOut: true };
    }
    if (!response.ok) return { lists: null, failed: true };
    return { lists: MyFriends.parse(await response.json()), failed: false };
  } catch {
    return { lists: null, failed: true };
  }
}

const without = (items: FriendItem[], id: string) => items.filter((item) => item.id !== id);

export function useFriends(enabled = true, everyMs?: number) {
  const [state, setState] = useState<Loaded>({ lists: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((count) => count + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void loadFriends().then((loaded) => {
      if (!current) return;
      setState((last) =>
        loaded.failed && !loaded.signedOut ? { lists: last.lists, failed: true } : loaded,
      );
    });
    return () => {
      current = false;
    };
  }, [enabled, attempt]);

  useOnReturn(enabled, reload);
  const signedOut = state.signedOut ?? false;
  useWhileVisible(enabled && !signedOut && everyMs !== undefined, everyMs ?? 0, reload);

  const change = useCallback(
    (to: (lists: MyFriends) => MyFriends) => {
      setState((last) => (last.lists ? { ...last, lists: to(last.lists) } : last));
      reload();
    },
    [reload],
  );

  const accept = useCallback(
    async (id: string) => {
      const result = await acceptFriend(id);
      if (result.ok) {
        change(({ friends, requests }) => ({
          friends: [...friends, ...requests.filter((item) => item.id === id)],
          requests: without(requests, id),
        }));
      } else if (result.reason === 'over') {
        change(({ friends, requests }) => ({ friends, requests: without(requests, id) }));
      }
      return result;
    },
    [change],
  );

  const remove = useCallback(
    async (id: string) => {
      const result = await removeFriend(id);
      if (result === 'removed') {
        change(({ friends, requests }) => ({
          friends: without(friends, id),
          requests: without(requests, id),
        }));
      }
      return result;
    },
    [change],
  );

  return {
    friends: state.lists?.friends ?? null,
    requests: state.lists?.requests ?? [],
    failed: state.failed,
    signedOut,
    accept,
    remove,
    reload,
  };
}
