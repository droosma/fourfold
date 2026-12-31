import { AlreadyInvited } from '@fourfold/protocol';
import type { Pace } from '@fourfold/protocol';
import { apiFetch } from './api';

const KEY = 'fourfold.invites';
const KEPT = 10;
const TTL_MS: Record<Pace, number> = {
  live: 10 * 60 * 1000,
  relaxed: 7 * 24 * 60 * 60 * 1000,
};

export const inviteTtlMs = (pace: Pace): number => TTL_MS[pace];

export type SendInviteResult =
  | { ok: true; gameId: string }
  | {
      ok: false;
      reason: 'already-invited' | 'not-a-friend' | 'too-many-games' | 'signed-out' | 'failed';
      gameId?: string;
    };

export async function sendInvite(friendshipId: string, pace: Pace): Promise<SendInviteResult> {
  try {
    const response = await apiFetch('/api/games', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ friendshipId, pace }),
    });
    if (response.status === 401) return { ok: false, reason: 'signed-out' };
    if (response.status === 404) return { ok: false, reason: 'not-a-friend' };
    if (response.status === 409) {
      const invited = AlreadyInvited.safeParse(await response.json());
      return invited.success
        ? { ok: false, reason: 'already-invited', gameId: invited.data.gameId }
        : { ok: false, reason: 'too-many-games' };
    }
    if (!response.ok) return { ok: false, reason: 'failed' };
    const { gameId } = (await response.json()) as { gameId?: unknown };
    return typeof gameId === 'string' ? { ok: true, gameId } : { ok: false, reason: 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export type SentInvite = {
  gameId: string;
  friendshipId: string;
  name: string;
  pace: Pace;
  endsAt: number;
};

function read(): SentInvite[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(stored) ? (stored as SentInvite[]) : [];
  } catch {
    return [];
  }
}

function write(invites: SentInvite[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(invites.slice(-KEPT)));
  } catch {
    return;
  }
}

const without = (gameId: string) => read().filter((invite) => invite.gameId !== gameId);

export const sentInvite = (gameId: string): SentInvite | null =>
  read().find((invite) => invite.gameId === gameId) ?? null;

export function rememberInvite(invite: SentInvite): void {
  const kept = without(invite.gameId).filter(
    (other) => other.friendshipId !== invite.friendshipId && other.endsAt > Date.now(),
  );
  write([...kept, invite]);
}

export function forgetInvite(gameId: string): void {
  if (sentInvite(gameId)) write(without(gameId));
}

export function forgetInvites(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    return;
  }
}
