import { afterEach, describe, expect, it, vi } from 'vitest';

import source from '../../public/sw.js?raw';

type Handler = (event?: unknown) => void;

function worker(urls: string[] = []) {
  const handlers: Record<string, Handler> = {};
  const windows = urls.map((url) => ({ url, postMessage: vi.fn(), focus: vi.fn() }));
  const scope = {
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    },
    skipWaiting: vi.fn(),
    registration: { showNotification: vi.fn() },
    clients: { matchAll: async () => windows, openWindow: vi.fn() },
  };
  new Function('self', source)(scope);

  async function fire(type: string, event: object) {
    let done: Promise<unknown> | undefined;
    handlers[type]!({ ...event, waitUntil: (work: Promise<unknown>) => (done = work) });
    await done;
  }
  const push = (tag: string) =>
    fire('push', { data: { json: () => ({ body: 'Your turn against Ben', tag }) } });
  const tap = async (tag: string) => {
    const close = vi.fn();
    await fire('notificationclick', { notification: { tag, close } });
    return close;
  };
  return { handlers, scope, windows, push, tap };
}

const at = (hour: number, minute = 0) => vi.setSystemTime(new Date(2026, 0, 1, hour, minute));

afterEach(() => {
  vi.useRealTimers();
});

describe('the service worker', () => {
  it('takes over at once', () => {
    const { handlers, scope } = worker();
    handlers['install']!();
    expect(scope.skipWaiting).toHaveBeenCalledOnce();
  });

  it('answers no request and caches nothing', () => {
    expect(Object.keys(worker().handlers)).toEqual(['install', 'push', 'notificationclick']);
    expect(source).not.toMatch(/caches|importScripts/);
  });

  it.each([
    [7, 59, true],
    [8, 0, false],
    [21, 59, false],
    [22, 0, true],
  ])('shows a message at %i:%i, silent: %s', async (hour, minute, silent) => {
    vi.useFakeTimers();
    at(hour, minute);
    const { scope, push } = worker();
    await push('turn:abc');
    expect(scope.registration.showNotification).toHaveBeenCalledExactlyOnceWith('Fourfold', {
      body: 'Your turn against Ben',
      tag: 'turn:abc',
      renotify: true,
      silent,
      icon: '/icons/icon-192.png',
    });
  });

  it.each([
    ['turn:abc', '#/game/abc'],
    ['match:abc', '#/game/abc'],
    ['invite:abc', '#/games'],
    ['rematch:abc', '#/games'],
    ['friend-request:f1', '#/friends'],
    ['friend:f1', '#/friends'],
  ])('sends the open app to the place of %s', async (tag, hash) => {
    const { scope, windows, tap } = worker([
      'https://fourfold.test/privacy',
      'https://fourfold.test/#/',
    ]);
    const close = await tap(tag);
    expect(close).toHaveBeenCalledOnce();
    expect(windows[0]!.postMessage).not.toHaveBeenCalled();
    expect(windows[1]!.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'open', hash });
    expect(windows[1]!.focus).toHaveBeenCalledOnce();
    expect(scope.clients.openWindow).not.toHaveBeenCalled();
  });

  it('opens the game when the app is closed', async () => {
    const { scope, tap } = worker();
    await tap('turn:abc');
    expect(scope.clients.openWindow).toHaveBeenCalledExactlyOnceWith('/#/game/abc');
  });
});
