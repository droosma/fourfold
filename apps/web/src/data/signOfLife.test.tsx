import { SIGN_MS, VISIBLE_HEADER } from '@fourfold/protocol';
import { act, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { noteSignedIn, wasSignedIn } from './signedIn';
import { robin } from '../test/fakeServer';
import { useSignOfLife } from './signOfLife';

let visibility: DocumentVisibilityState;
let signs: number;
let status: number;

beforeEach(() => {
  vi.useFakeTimers();
  visibility = 'visible';
  signs = 0;
  status = 200;
  noteSignedIn(true);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
    if (new Headers(init?.headers).has(VISIBLE_HEADER)) signs += 1;
    return String(_).endsWith('/api/me') && status === 200
      ? Response.json(robin)
      : new Response(null, { status: status === 200 ? 404 : status });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const become = (next: DocumentVisibilityState) => {
  visibility = next;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};

describe('useSignOfLife', () => {
  it('sends a sign at once and then every minute while the page is visible', async () => {
    renderHook(() => useSignOfLife(true));
    await wait(0);
    expect(signs).toBe(1);
    await wait(SIGN_MS * 3);
    expect(signs).toBe(4);
  });

  it('sends none while the page is hidden, and one at once when it comes back', async () => {
    visibility = 'hidden';
    renderHook(() => useSignOfLife(true));
    await wait(SIGN_MS * 4);
    expect(signs).toBe(0);

    become('visible');
    await wait(0);
    expect(signs).toBe(1);

    become('hidden');
    await wait(SIGN_MS * 4);
    expect(signs).toBe(1);
  });

  it('sends none without a signed-in player', async () => {
    noteSignedIn(false);
    renderHook(() => useSignOfLife(true));
    await wait(SIGN_MS * 2);
    expect(signs).toBe(0);
  });

  it('sends one at once when the player signs in', async () => {
    noteSignedIn(false);
    renderHook(() => useSignOfLife(true));
    await wait(0);
    expect(signs).toBe(0);

    act(() => noteSignedIn(true));
    await wait(0);
    expect(signs).toBe(1);
  });

  it('stops when the session ended', async () => {
    status = 401;
    renderHook(() => useSignOfLife(true));
    await wait(SIGN_MS * 3);
    expect(signs).toBe(1);
    expect(wasSignedIn()).toBe(false);
  });
});

describe('the sign of life of the app', () => {
  it.each(['#/', '#/games', '#/rules', '#/bot', '#/friends'])(
    'goes out once a minute on %s, and never from a hidden page',
    async (hash) => {
      window.location.hash = hash;
      render(<App />);
      await wait(0);
      await wait(SIGN_MS);
      await wait(SIGN_MS);
      expect(signs).toBe(3);

      become('hidden');
      await wait(SIGN_MS * 4);
      expect(signs).toBe(3);
    },
  );
});
