import { MyFriendLinks } from '@fourfold/protocol';
import type { FriendLinkItem } from '@fourfold/protocol';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './api';
import { forgetEndedCodes, savedLinkCodes } from './friendLink';
import { noteSignedIn } from './signedIn';
import { useOnReturn } from './useOnReturn';

const TICK_MS = 60_000;

async function loadLinks(): Promise<FriendLinkItem[] | 'signed-out' | 'failed'> {
  try {
    const response = await apiFetch('/api/me/friend-links');
    if (response.status === 401) {
      noteSignedIn(false);
      return 'signed-out';
    }
    if (!response.ok) return 'failed';
    return MyFriendLinks.parse(await response.json()).links;
  } catch {
    return 'failed';
  }
}

export function useFriendLinks(playerId: string) {
  const [loaded, setLoaded] = useState<FriendLinkItem[]>([]);
  const [failure, setFailure] = useState<'signed-out' | 'failed' | null>(null);
  const [now, setNow] = useState(Date.now);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((count) => count + 1), []);

  useEffect(() => {
    let current = true;
    const saved = Object.keys(savedLinkCodes(playerId));
    void loadLinks().then((links) => {
      if (!current) return;
      if (typeof links === 'string') return setFailure(links);
      setFailure(null);
      forgetEndedCodes(playerId, saved, links);
      setNow(Date.now());
      setLoaded(links);
    });
    return () => {
      current = false;
    };
  }, [playerId, attempt]);

  useOnReturn(true, reload);

  const links = loaded.filter(({ endsAt }) => endsAt > now);
  const next =
    links.length === 0 ? null : Math.min(TICK_MS, ...links.map(({ endsAt }) => endsAt - now));

  useEffect(() => {
    if (next === null) return;
    const timer = setTimeout(() => setNow(Date.now()), next);
    return () => clearTimeout(timer);
  }, [now, next]);

  return { links, failure, now, reload };
}
