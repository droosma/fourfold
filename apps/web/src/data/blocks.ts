import { MyBlocks } from '@fourfold/protocol';
import { useSyncExternalStore } from 'react';
import { apiFetch } from './api';

export type BlockResult = 'blocked' | 'signed-out' | 'player-gone' | 'too-many-blocks' | 'failed';

export type UnblockResult = 'unblocked' | 'signed-out' | 'failed';

export async function blockPlayer(gameId: string): Promise<BlockResult> {
  try {
    const response = await apiFetch('/api/me/blocks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId }),
    });
    if (response.status === 401) return 'signed-out';
    if (response.status === 409) {
      const { error } = (await response.json()) as { error?: unknown };
      return error === 'player-gone' || error === 'too-many-blocks' ? error : 'failed';
    }
    return response.ok ? 'blocked' : 'failed';
  } catch {
    return 'failed';
  }
}

export async function unblockPlayer(id: string): Promise<UnblockResult> {
  try {
    const path = `/api/me/blocks/${encodeURIComponent(id)}`;
    const response = await apiFetch(path, { method: 'DELETE' });
    if (response.status === 401) return 'signed-out';
    return response.ok || response.status === 404 ? 'unblocked' : 'failed';
  } catch {
    return 'failed';
  }
}

export async function loadBlocks(): Promise<MyBlocks | null> {
  const response = await apiFetch('/api/me/blocks');
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`/api/me/blocks answered HTTP ${response.status}`);
  return MyBlocks.parse(await response.json());
}

const BLOCKED_KEY = 'fourfold.blocked';
const listeners = new Set<() => void>();

let unstored: string[] = [];

function blockedGames(): string[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(BLOCKED_KEY) ?? '[]');
    return [...(Array.isArray(stored) ? (stored as string[]) : []), ...unstored];
  } catch {
    return unstored;
  }
}

function changed(): void {
  for (const listener of listeners) listener();
}

export function rememberBlocked(gameId: string): void {
  try {
    sessionStorage.setItem(BLOCKED_KEY, JSON.stringify([...blockedGames(), gameId]));
  } catch {
    unstored = [...unstored, gameId];
  }
  changed();
}

export function forgetBlocked(): void {
  unstored = [];
  try {
    sessionStorage.removeItem(BLOCKED_KEY);
  } catch {
    console.error('could not forget the blocked games');
  }
  changed();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBlocked(gameId: string | undefined): boolean {
  return useSyncExternalStore(
    subscribe,
    () => gameId !== undefined && blockedGames().includes(gameId),
  );
}
