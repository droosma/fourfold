import { MyGames } from '@fourfold/protocol';
import type { OpenGameItem, Pace } from '@fourfold/protocol';
import { useEffect, useState } from 'react';
import { apiFetch } from './api';
import { noteSignedIn } from './signedIn';

export type CreateResult =
  { ok: true; gameId: string } | { ok: false; reason: 'signed-out' | 'too-many-games' | 'failed' };

export type CancelResult = 'cancelled' | 'gone' | 'started' | 'signed-out' | 'failed';

export type MyGamesState =
  | { status: 'off' | 'loading' | 'signed-out' | 'failed' }
  | { status: 'ready'; open: OpenGameItem[] };

const MADE_KEY = 'fourfold.made';
const MADE_KEPT = 20;

function madeGames(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(MADE_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export const wasMadeHere = (gameId: string) => madeGames().includes(gameId);

function rememberMade(gameId: string): void {
  try {
    localStorage.setItem(MADE_KEY, JSON.stringify([gameId, ...madeGames()].slice(0, MADE_KEPT)));
  } catch {
    return;
  }
}

export function forgetMadeGames(): void {
  try {
    localStorage.removeItem(MADE_KEY);
  } catch {
    return;
  }
}

export const inviteLink = (gameId: string, pace: Pace) =>
  `${location.origin}${location.pathname}#/game/${gameId}?invite=1${pace === 'relaxed' ? '&pace=relaxed' : ''}`;

export async function createGame(pace: Pace): Promise<CreateResult> {
  try {
    const response = await apiFetch('/api/games', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pace }),
    });
    if (response.status === 401) return { ok: false, reason: 'signed-out' };
    if (response.status === 409) return { ok: false, reason: 'too-many-games' };
    if (!response.ok) return { ok: false, reason: 'failed' };
    const { gameId } = (await response.json()) as { gameId?: unknown };
    if (typeof gameId !== 'string') return { ok: false, reason: 'failed' };
    rememberMade(gameId);
    return { ok: true, gameId };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export async function cancelGame(gameId: string): Promise<CancelResult> {
  try {
    const response = await apiFetch(`/api/games/${encodeURIComponent(gameId)}/invite`, {
      method: 'DELETE',
    });
    if (response.ok) return 'cancelled';
    if (response.status === 401) return 'signed-out';
    if (response.status === 404) return 'gone';
    return response.status === 409 ? 'started' : 'failed';
  } catch {
    return 'failed';
  }
}

async function loadGames(): Promise<MyGamesState> {
  try {
    const response = await apiFetch('/api/me/games');
    if (response.status === 401) {
      noteSignedIn(false);
      return { status: 'signed-out' };
    }
    if (!response.ok) return { status: 'failed' };
    return { status: 'ready', open: MyGames.parse(await response.json()).open };
  } catch {
    return { status: 'failed' };
  }
}

export function useMyGames(enabled: boolean): MyGamesState {
  const [state, setState] = useState<MyGamesState>({ status: enabled ? 'loading' : 'off' });

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void loadGames().then((loaded) => {
      if (current) setState(loaded);
    });
    return () => {
      current = false;
    };
  }, [enabled]);

  return state;
}
