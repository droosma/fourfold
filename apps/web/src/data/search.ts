import { SearchReply } from '@fourfold/protocol';
import type { FinishedGameItem, MyGames, OpenGameItem } from '@fourfold/protocol';
import { apiFetch } from './api';
import { wasMadeHere } from './games';
import { sentInvite } from './invite';

export const SEARCH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const CLOCK_SLACK_MS = 60_000;
const KEY = 'fourfold.search';
const OPENED_KEY = 'fourfold.opened';
const OPENED_KEPT = 50;

export type SearchOutcome =
  | { state: 'matched'; gameId: string }
  | { state: 'waiting'; endsAt: number }
  | { state: 'failed'; reason: 'too-many-games' | 'signed-out' | 'failed' };

export type StopOutcome = 'stopped' | 'gone' | 'signed-out' | 'failed';

export async function searchOpponent(): Promise<SearchOutcome> {
  try {
    const response = await apiFetch('/api/search', { method: 'POST' });
    if (response.status === 401) return { state: 'failed', reason: 'signed-out' };
    if (response.status === 409) return { state: 'failed', reason: 'too-many-games' };
    if (!response.ok) return { state: 'failed', reason: 'failed' };
    const reply = SearchReply.parse(await response.json());
    if (reply.state === 'waiting') rememberSearch(reply.endsAt);
    else {
      forgetSearch();
      noteOpened(reply.gameId);
    }
    return reply;
  } catch {
    return { state: 'failed', reason: 'failed' };
  }
}

export async function stopSearch(): Promise<StopOutcome> {
  try {
    const response = await apiFetch('/api/search', { method: 'DELETE' });
    if (response.status === 401) return 'signed-out';
    if (response.status === 404) return 'gone';
    return response.ok ? 'stopped' : 'failed';
  } catch {
    return 'failed';
  }
}

type Remembered = { endsAt: number; askedAt: number; seen: string[] };

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

function remembered(): Remembered | null {
  const stored = readJson(KEY) as Partial<Remembered> | null;
  return typeof stored?.endsAt === 'number' && Array.isArray(stored.seen)
    ? (stored as Remembered)
    : null;
}

const rememberSearch = (endsAt: number) =>
  writeJson(KEY, { endsAt, askedAt: Date.now(), seen: [] } satisfies Remembered);

export const forgetSearch = () => writeJson(KEY, null);

function opened(): string[] {
  const stored = readJson(OPENED_KEY);
  return Array.isArray(stored) ? (stored as string[]) : [];
}

export function noteOpened(gameId: string): void {
  if (opened().includes(gameId)) return;
  writeJson(OPENED_KEY, [...opened(), gameId].slice(-OPENED_KEPT));
}

export function forgetSearches(): void {
  forgetSearch();
  writeJson(OPENED_KEY, null);
}

export type Followed = {
  waiting: { endsAt: number } | null;
  found: OpenGameItem | null;
  missed: boolean;
};

const NOTHING: Followed = { waiting: null, found: null, missed: false };

function follow(games: MyGames, now: number): { followed: Followed; kept: Remembered | null } {
  const last = remembered();
  const search = games.searches[0];
  if (search) {
    const listed = [...games.open, ...games.finished].map((game) => game.gameId);
    const kept = {
      endsAt: search.endsAt,
      askedAt: search.endsAt - SEARCH_TTL_MS,
      seen: [...new Set([...(last?.seen ?? []), ...listed])],
    };
    return { followed: { ...NOTHING, waiting: search.endsAt > now ? search : null }, kept };
  }
  if (!last) return { followed: NOTHING, kept: null };
  const fits = (game: OpenGameItem | FinishedGameItem, at: number) =>
    game.pace === 'relaxed' &&
    !last.seen.includes(game.gameId) &&
    at >= last.askedAt - CLOCK_SLACK_MS &&
    !wasMadeHere(game.gameId) &&
    sentInvite(game.gameId) === null;
  const matches = games.open.filter((game) => !game.waits && fits(game, game.openedAt));
  const found = matches.find((game) => !opened().includes(game.gameId));
  if (found) return { followed: { ...NOTHING, found }, kept: last };
  const over = matches.length > 0 || games.finished.some((game) => fits(game, game.endedAt));
  if (!over && now >= last.endsAt) return { followed: { ...NOTHING, missed: true }, kept: last };
  return { followed: NOTHING, kept: null };
}

export const followSearch = (games: MyGames, now: number): Followed => follow(games, now).followed;

export function keepSearch(games: MyGames, now: number): void {
  writeJson(KEY, follow(games, now).kept);
}
