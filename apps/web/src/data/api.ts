import { AuthConfig } from '@fourfold/protocol';

const TEST_PLAYER_KEY = 'fourfold.dev';

export const READ_LIMIT_MS = 10_000;
export const CHANGE_LIMIT_MS = 15_000;

export function chooseTestPlayer(name: string): void {
  if (import.meta.env.DEV) {
    sessionStorage.setItem(TEST_PLAYER_KEY, name);
  }
}

export function forgetTestPlayer(): void {
  if (import.meta.env.DEV) {
    sessionStorage.removeItem(TEST_PLAYER_KEY);
  }
}

function apiUrl(path: string): string {
  const url = new URL(path, `${location.protocol}//${location.host}`);
  if (import.meta.env.DEV) {
    const name = sessionStorage.getItem(TEST_PLAYER_KEY);
    if (name) url.searchParams.set('dev', name);
  }
  return url.href;
}

export function wsUrl(path: string): string {
  const url = new URL(apiUrl(path));
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.href;
}

export function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const limit = new AbortController();
  const reads = (init?.method ?? 'GET') === 'GET';
  setTimeout(
    () => limit.abort(new DOMException('The server did not answer', 'TimeoutError')),
    reads ? READ_LIMIT_MS : CHANGE_LIMIT_MS,
  );
  return fetch(apiUrl(path), { ...init, signal: init?.signal ?? limit.signal });
}

export async function readAuthConfig(): Promise<AuthConfig | null> {
  try {
    const response = await apiFetch('/api/auth/config');
    return response.ok ? AuthConfig.parse(await response.json()) : null;
  } catch {
    return null;
  }
}
