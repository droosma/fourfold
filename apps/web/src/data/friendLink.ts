import { FriendLimit, FriendLink, FriendLinkView } from '@fourfold/protocol';
import { apiFetch } from './api';

export type MakeLinkResult =
  { ok: true; link: FriendLink } | { ok: false; reason: 'too-many' | 'signed-out' | 'failed' };

export type LinkChangeResult = 'done' | 'gone' | 'signed-out' | 'failed';

type LinkRefusal = 'over' | 'limited' | 'signed-out' | 'failed';

export type OpenLinkResult =
  { ok: true; view: FriendLinkView } | { ok: false; reason: LinkRefusal };

export type AcceptLinkResult =
  | { ok: true }
  | { ok: false; reason: LinkRefusal | 'own-link' | 'already-friends' }
  | ({ ok: false; reason: 'limit' } & FriendLimit);

const OWN_LINKS = '/api/me/friend-links';

const send = (path: string, method: string, body?: object) =>
  apiFetch(path, {
    method,
    ...(body && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });

export async function makeFriendLink(): Promise<MakeLinkResult> {
  try {
    const response = await send(OWN_LINKS, 'POST');
    if (response.status === 401) return { ok: false, reason: 'signed-out' };
    if (response.status === 409) return { ok: false, reason: 'too-many' };
    if (!response.ok) return { ok: false, reason: 'failed' };
    return { ok: true, link: FriendLink.parse(await response.json()) };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

async function change(path: string, method: string, body?: object): Promise<LinkChangeResult> {
  try {
    const response = await send(path, method, body);
    if (response.status === 401) return 'signed-out';
    if (response.status === 404) return 'gone';
    return response.ok ? 'done' : 'failed';
  } catch {
    return 'failed';
  }
}

const linkPath = (id: string) => `${OWN_LINKS}/${encodeURIComponent(id)}`;

export const renameFriendLink = (id: string, name: string) =>
  change(linkPath(id), 'PATCH', { name });

export const extendFriendLink = (id: string) => change(`${linkPath(id)}/extend`, 'POST');

export const stopFriendLink = (id: string) => change(linkPath(id), 'DELETE');

export const stopFriendLinks = () => change(OWN_LINKS, 'DELETE');

const sendCode = (action: 'open' | 'accept', code: string) =>
  send(`/api/friend-link/${action}`, 'POST', { code });

function refusalOf({ status }: Response): LinkRefusal {
  if (status === 401) return 'signed-out';
  if (status === 404 || status === 400) return 'over';
  return status === 429 ? 'limited' : 'failed';
}

export async function openFriendLink(code: string): Promise<OpenLinkResult> {
  try {
    const response = await sendCode('open', code);
    if (!response.ok) return { ok: false, reason: refusalOf(response) };
    return { ok: true, view: FriendLinkView.parse(await response.json()) };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export async function acceptFriendLink(code: string): Promise<AcceptLinkResult> {
  try {
    const response = await sendCode('accept', code);
    if (response.ok) return { ok: true };
    if (response.status !== 409) return { ok: false, reason: refusalOf(response) };
    const body = (await response.json()) as { error?: unknown };
    if (body.error === 'own-link' || body.error === 'already-friends') {
      return { ok: false, reason: body.error };
    }
    return { ok: false, reason: 'limit', ...FriendLimit.parse(body) };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export const FRIEND_LINK_ROUTE = '#/friend';

export const friendCodeOf = (hash: string) => /^#\/friend\/([A-Za-z0-9_-]+)$/.exec(hash)?.[1];

export const friendLinkUrl = (code: string) =>
  `${location.origin}${location.pathname}${FRIEND_LINK_ROUTE}/${code}`;

const OPENED_KEY = 'fourfold.friendLink';
let openedHere: string | null = null;

export function keepOpenedCode(code: string): void {
  openedHere = code;
  try {
    sessionStorage.setItem(OPENED_KEY, code);
  } catch {
    return;
  }
}

export function openedCode(): string | null {
  try {
    return sessionStorage.getItem(OPENED_KEY) ?? openedHere;
  } catch {
    return openedHere;
  }
}

export function dropOpenedCode(): void {
  openedHere = null;
  try {
    sessionStorage.removeItem(OPENED_KEY);
  } catch {
    return;
  }
}

const CODES_PREFIX = 'fourfold.friendLinks.';

export function savedLinkCodes(playerId: string): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(CODES_PREFIX + playerId) ?? '{}');
    return typeof saved === 'object' && saved !== null ? (saved as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function saveLinkCode(playerId: string, id: string, code: string): void {
  try {
    const codes = { ...savedLinkCodes(playerId), [id]: code };
    localStorage.setItem(CODES_PREFIX + playerId, JSON.stringify(codes));
  } catch {
    return;
  }
}

export function forgetEndedCodes(
  playerId: string,
  saved: string[],
  listed: { id: string }[],
): void {
  const ended = saved.filter((id) => !listed.some((link) => link.id === id));
  if (ended.length === 0) return;
  const codes = savedLinkCodes(playerId);
  for (const id of ended) delete codes[id];
  try {
    localStorage.setItem(CODES_PREFIX + playerId, JSON.stringify(codes));
  } catch {
    return;
  }
}

export function forgetLinkCodes(): void {
  dropOpenedCode();
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(CODES_PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    return;
  }
}
