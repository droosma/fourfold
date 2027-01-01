import { MyGames, SIGN_MS } from '@fourfold/protocol';
import type { OpenGameItem, Pace } from '@fourfold/protocol';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './api';
import { noteSignedIn } from './signedIn';
import { signHeaders } from './signOfLife';
import { useOnReturn } from './useOnReturn';
import { useWhileVisible } from './useWhileVisible';

export type CreateResult =
  { ok: true; gameId: string } | { ok: false; reason: 'signed-out' | 'too-many-games' | 'failed' };

export type CancelResult = 'cancelled' | 'gone' | 'started' | 'signed-out' | 'failed';

const MADE_KEY = 'fourfold.made';
const MADE_KEPT = 20;

export const TOO_MANY_GAMES = 'You have too many open games. Finish or cancel one first.';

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

/** The other player did not move in time, so you can end the game. `now` is on the clock of this device. */
export const theirTimeIsOver = ({ yourTurn, endsAt, waits }: OpenGameItem, now: number) =>
  !yourTurn && !waits && endsAt !== null && endsAt <= now;

export const waitsForYou = (game: OpenGameItem, now: number) =>
  game.yourTurn || theirTimeIsOver(game, now);

function inDeviceTime(games: MyGames): MyGames {
  const ahead = games.now === undefined ? 0 : Date.now() - games.now;
  const shifted = <T extends { endsAt: number | null }>(item: T): T =>
    item.endsAt === null ? item : { ...item, endsAt: item.endsAt + ahead };
  return {
    ...games,
    open: games.open.map((game) => ({ ...shifted(game), openedAt: game.openedAt + ahead })),
    finished: games.finished.map((game) => ({ ...game, endedAt: game.endedAt + ahead })),
    rematches: games.rematches.map(shifted),
    invites: games.invites.map(shifted),
    searches: games.searches.map(shifted),
  };
}

type Loaded = { games: MyGames | null; failed: boolean; signedOut?: boolean };

export async function loadGames(): Promise<Loaded> {
  try {
    const response = await apiFetch('/api/me/games', { headers: signHeaders() });
    if (response.status === 401) {
      noteSignedIn(false);
      return { games: null, failed: true, signedOut: true };
    }
    if (!response.ok) return { games: null, failed: true };
    return { games: inDeviceTime(MyGames.parse(await response.json())), failed: false };
  } catch {
    return { games: null, failed: true };
  }
}

/** Loads the games again when the page comes back and once a minute while it is visible. A failed load keeps the games of the last one. */
export function useMyGames(enabled = true) {
  const [state, setState] = useState<Loaded>({ games: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((count) => count + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void loadGames().then((loaded) => {
      if (!current) return;
      setState((last) =>
        loaded.failed && !loaded.signedOut ? { games: last.games, failed: true } : loaded,
      );
    });
    return () => {
      current = false;
    };
  }, [enabled, attempt]);

  const signedOut = state.signedOut ?? false;

  useOnReturn(enabled, reload);

  useWhileVisible(enabled && !signedOut, SIGN_MS, reload);

  return { games: state.games, failed: state.failed, signedOut, reload };
}
