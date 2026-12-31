import { SIGN_MS, VISIBLE_HEADER } from '@fourfold/protocol';
import { useEffect, useSyncExternalStore } from 'react';
import { apiFetch } from './api';
import { noteSignedIn, subscribeSignedIn, wasSignedIn } from './signedIn';
import { useOnReturn } from './useOnReturn';
import { useWhileVisible } from './useWhileVisible';

export const signHeaders = (): Record<string, string> =>
  document.visibilityState === 'visible' ? { [VISIBLE_HEADER]: '1' } : {};

async function sendSign(): Promise<void> {
  try {
    const response = await apiFetch('/api/me/games', { headers: signHeaders() });
    if (response.status === 401) noteSignedIn(false);
  } catch {
    return;
  }
}

const tick = () => void sendSign();

/** For the screens that do not load the games themselves: those loads carry the sign. */
export function useSignOfLife(enabled: boolean): void {
  const signedIn = useSyncExternalStore(subscribeSignedIn, wasSignedIn);
  const active = enabled && signedIn;
  useEffect(() => {
    if (active && document.visibilityState === 'visible') tick();
  }, [active]);
  useOnReturn(active, tick);
  useWhileVisible(active, SIGN_MS, tick);
}
