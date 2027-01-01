import { Me } from '@fourfold/protocol';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, forgetTestPlayer } from './api';
import { forgetBlocked } from './blocks';
import { forgetLinkCodes } from './friendLink';
import { forgetMadeGames } from './games';
import { forgetInvites } from './invite';
import { dropSubscription, syncSubscription } from './push';
import { forgetSearches } from './search';
import { noteSignedIn } from './signedIn';

export type PlayerState =
  { status: 'loading' | 'signed-out' | 'unreachable' } | { status: 'signed-in'; player: Me };

export class OpenGamesError extends Error {}

function forgetPlayer(): void {
  forgetTestPlayer();
  forgetMadeGames();
  forgetBlocked();
  forgetInvites();
  forgetSearches();
  noteSignedIn(false);
  void dropSubscription();
}

async function stateFrom(response: Response): Promise<PlayerState> {
  if (response.status === 401) {
    noteSignedIn(false);
    return { status: 'signed-out' };
  }
  if (!response.ok) throw new Error(`/api/me answered HTTP ${response.status}`);
  const player = Me.parse(await response.json());
  noteSignedIn(true);
  void syncSubscription(player.id);
  return { status: 'signed-in', player };
}

export function usePlayer() {
  const [state, setState] = useState<PlayerState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void apiFetch('/api/me')
      .then(stateFrom)
      .catch((): PlayerState => ({ status: 'unreachable' }))
      .then((loaded) => {
        if (current) setState(loaded);
      });
    return () => {
      current = false;
    };
  }, [attempt]);

  const change = useCallback(
    async (body: { name: string } | { showOnline: boolean }): Promise<boolean> => {
      try {
        const next = await stateFrom(
          await apiFetch('/api/me', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }),
        );
        setState(next);
        return next.status === 'signed-in';
      } catch {
        return false;
      }
    },
    [],
  );

  const rename = useCallback((name: string) => change({ name }), [change]);

  const setShowOnline = useCallback((showOnline: boolean) => change({ showOnline }), [change]);

  const signOut = useCallback(async (): Promise<boolean> => {
    const response = await apiFetch('/api/auth/signout', { method: 'POST' });
    if (!response.ok && response.status !== 401) {
      throw new Error(`/api/auth/signout answered HTTP ${response.status}`);
    }
    forgetPlayer();
    setState({ status: 'signed-out' });
    return true;
  }, []);

  const deleteAccount = useCallback(async (): Promise<boolean> => {
    const response = await apiFetch('/api/me', { method: 'DELETE' });
    if (response.status === 409) {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
      if (body?.error === 'open-games') throw new OpenGamesError();
    }
    if (!response.ok && response.status !== 401) {
      throw new Error(`DELETE /api/me answered HTTP ${response.status}`);
    }
    forgetPlayer();
    if (response.ok) forgetLinkCodes();
    setState({ status: 'signed-out' });
    return response.ok;
  }, []);

  const reload = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((count) => count + 1);
  }, []);

  return { state, rename, setShowOnline, signOut, deleteAccount, reload };
}
