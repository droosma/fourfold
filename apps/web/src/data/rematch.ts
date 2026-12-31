import { apiFetch } from './api';

export type AcceptResult =
  | { ok: true; gameId: string }
  | { ok: false; reason: 'gone' | 'too-many-games' | 'player-gone' | 'signed-out' | 'failed' };

export type DeclineResult = 'declined' | 'signed-out' | 'failed';

const pathOf = (gameId: string) => `/api/games/${encodeURIComponent(gameId)}/rematch`;

export async function acceptRematch(gameId: string): Promise<AcceptResult> {
  try {
    const response = await apiFetch(pathOf(gameId), { method: 'POST' });
    if (response.status === 401) return { ok: false, reason: 'signed-out' };
    if (response.status === 404) return { ok: false, reason: 'gone' };
    if (response.status === 409) {
      const { error } = (await response.json()) as { error?: unknown };
      const known = error === 'too-many-games' || error === 'player-gone';
      return { ok: false, reason: known ? error : 'failed' };
    }
    if (!response.ok) return { ok: false, reason: 'failed' };
    const { gameId: next } = (await response.json()) as { gameId?: unknown };
    return typeof next === 'string' ? { ok: true, gameId: next } : { ok: false, reason: 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export async function declineRematch(gameId: string): Promise<DeclineResult> {
  try {
    const response = await apiFetch(pathOf(gameId), { method: 'DELETE' });
    if (response.status === 401) return 'signed-out';
    return response.ok || response.status === 404 ? 'declined' : 'failed';
  } catch {
    return 'failed';
  }
}
