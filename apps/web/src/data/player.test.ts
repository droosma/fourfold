import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakePush, PUSH_KEY } from '../test/fakePush';
import { fakeServer, robin } from '../test/fakeServer';
import { saveLinkCode, savedLinkCodes } from './friendLink';
import { usePlayer } from './player';

afterEach(() => vi.unstubAllGlobals());

async function load() {
  const hook = renderHook(() => usePlayer());
  await waitFor(() => expect(hook.result.current.state.status).not.toBe('loading'));
  return hook.result;
}

describe('usePlayer', () => {
  it('ends the notifications of this browser at sign-out', async () => {
    const { registration, unsubscribe } = fakePush();
    await registration.pushManager.subscribe();
    fakeServer({
      'GET /api/me': () => Response.json(robin),
      'POST /api/auth/signout': () => new Response(null, { status: 204 }),
    });
    const player = await load();
    await act(() => player.current.signOut());
    await waitFor(() => expect(unsubscribe).toHaveBeenCalledOnce());
  });

  it('stores the device again once the player is loaded', async () => {
    fakePush({ permission: 'granted', existingKey: [1, 0, 1] });
    localStorage.setItem('fourfold.push', robin.id);
    const calls = fakeServer({
      'GET /api/me': () => Response.json(robin),
      'GET /api/push': () => Response.json({ publicKey: PUSH_KEY }),
      'PUT /api/me/push': () => new Response(null, { status: 204 }),
    });
    await load();
    await waitFor(() =>
      expect(calls.map(({ method, path }) => `${method} ${path}`)).toEqual([
        'GET /api/me',
        'GET /api/push',
        'PUT /api/me/push',
      ]),
    );
    localStorage.clear();
  });

  it.each([
    ['signed-in', () => Response.json(robin)],
    ['signed-out', () => new Response(null, { status: 401 })],
    ['unreachable', () => new Response(null, { status: 502 })],
    ['unreachable', () => new Response('<!doctype html>')],
    ['unreachable', () => Promise.reject(new TypeError('offline'))],
  ])('is %s for that answer', async (status, answer) => {
    fakeServer({ 'GET /api/me': answer });
    const player = await load();
    expect(player.current.state.status).toBe(status);
  });

  it('takes the new name of a rename', async () => {
    const calls = fakeServer({
      'GET /api/me': () => Response.json(robin),
      'PATCH /api/me': () => Response.json({ ...robin, name: 'Sam' }),
    });
    const player = await load();
    await act(async () => expect(await player.current.rename('Sam')).toBe(true));
    expect(player.current.state).toMatchObject({ player: { name: 'Sam' } });
    expect(calls.at(-1)).toMatchObject({ method: 'PATCH', body: { name: 'Sam' } });
  });

  it('keeps the player when a rename fails', async () => {
    fakeServer({
      'GET /api/me': () => Response.json(robin),
      'PATCH /api/me': () => new Response(null, { status: 500 }),
    });
    const player = await load();
    await act(async () => expect(await player.current.rename('Sam')).toBe(false));
    expect(player.current.state).toEqual({ status: 'signed-in', player: robin });
  });

  it('signs out', async () => {
    fakeServer({
      'GET /api/me': () => Response.json(robin),
      'POST /api/auth/signout': () => new Response(null, { status: 204 }),
    });
    const player = await load();
    await act(() => player.current.signOut());
    expect(player.current.state).toEqual({ status: 'signed-out' });
  });

  it('forgets the search and the opened games at sign-out', async () => {
    fakeServer({
      'GET /api/me': () => Response.json(robin),
      'POST /api/auth/signout': () => new Response(null, { status: 204 }),
    });
    const player = await load();
    localStorage.setItem('fourfold.search', '{"endsAt":1,"askedAt":0,"seen":[]}');
    localStorage.setItem('fourfold.opened', '["g1"]');
    await act(() => player.current.signOut());
    expect(localStorage.getItem('fourfold.search')).toBeNull();
    expect(localStorage.getItem('fourfold.opened')).toBeNull();
  });

  it.each([
    [204, true],
    [401, false],
  ])('is signed out after a delete that answers %i, deleted: %s', async (status, deleted) => {
    const calls = fakeServer({
      'GET /api/me': () => Response.json(robin),
      'DELETE /api/me': () => new Response(null, { status }),
    });
    const player = await load();
    saveLinkCode(robin.id, 'a', 'sample');
    await act(async () => expect(await player.current.deleteAccount()).toBe(deleted));
    expect(savedLinkCodes(robin.id)).toEqual(deleted ? {} : { a: 'sample' });
    expect(player.current.state).toEqual({ status: 'signed-out' });
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/me' });
  });

  it('keeps the player when a delete fails', async () => {
    fakeServer({ 'GET /api/me': () => Response.json(robin) });
    const player = await load();
    await expect(player.current.deleteAccount()).rejects.toThrow('404');
    expect(player.current.state.status).toBe('signed-in');
  });

  it('keeps the player when a sign-out fails', async () => {
    fakeServer({ 'GET /api/me': () => Response.json(robin) });
    const player = await load();
    await expect(player.current.signOut()).rejects.toThrow('404');
    expect(player.current.state.status).toBe('signed-in');
  });
});
