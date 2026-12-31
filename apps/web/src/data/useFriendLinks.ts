import { MyFriendLinks } from '@fourfold/protocol';
import type { FriendLinkItem } from '@fourfold/protocol';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './api';
import { forgetEndedCodes, savedLinkCodes } from './friendLink';
import { noteSignedIn } from './signedIn';
import { useOnReturn } from './useOnReturn';

const TICK_MS = 60_000;

async function loadLinks(): Promise<FriendLinkItem[] | null> {
  try {
    const response = await apiFetch('/api/me/friend-links');
    if (response.status === 401) noteSignedIn(false);
    if (!response.ok) return null;
    return MyFriendLinks.parse(await response.json()).links;
  } catch {
    return null;
  }
}

export function useFriendLinks(playerId: string) {
  const [loaded, setLoaded] = useState<FriendLinkItem[]>([]);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((count) => count + 1), []);

  useEffect(() => {
    let current = true;
    const saved = Object.keys(savedLinkCodes(playerId));
    void loadLinks().then((links) => {
      if (!current) return;
      setFailed(!links);
      if (!links) return;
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

  return { links, failed, now, reload };
}
