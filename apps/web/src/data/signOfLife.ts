import { SIGN_MS, VISIBLE_HEADER } from '@fourfold/protocol';
import { useEffect } from 'react';
import { apiFetch } from './api';
import { noteSignedIn, wasSignedIn } from './signedIn';
import { useOnReturn } from './useOnReturn';
import { useWhileVisible } from './useWhileVisible';

export const signHeaders = (): Record<string, string> =>
  document.visibilityState === 'visible' ? { [VISIBLE_HEADER]: '1' } : {};

async function sendSign(): Promise<void> {
  if (!wasSignedIn()) return;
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
  useEffect(() => {
    if (enabled && document.visibilityState === 'visible') tick();
  }, [enabled]);
  useOnReturn(enabled, tick);
  useWhileVisible(enabled, SIGN_MS, tick);
}
