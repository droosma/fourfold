import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeServer } from '../test/fakeServer';
import { CHANGE_LIMIT_MS, READ_LIMIT_MS, apiFetch, chooseTestPlayer } from './api';
import { forgetTestPlayer } from './api';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('apiFetch', () => {
  it.each([
    ['GET', READ_LIMIT_MS],
    ['PATCH', CHANGE_LIMIT_MS],
  ])('stops a %s that has no answer after %i ms', async (method, limit) => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
      });
    });
    const failed = vi.fn();
    void apiFetch('/api/me', { method }).catch(failed);
    await vi.advanceTimersByTimeAsync(limit - 1);
    expect(failed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(failed).toHaveBeenCalledOnce();
  });

  it('adds the test player of this tab, until it is forgotten', async () => {
    const calls = fakeServer({});
    chooseTestPlayer('Ana');
    await apiFetch('/api/me');
    forgetTestPlayer();
    await apiFetch('/api/me');
    expect(calls.map((call) => call.search)).toEqual(['?dev=Ana', '']);
  });
});
