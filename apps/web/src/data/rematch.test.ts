import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeServer } from '../test/fakeServer';
import { acceptRematch, declineRematch } from './rematch';

const refused = (error: string) => () =>
  Response.json({ error, player: 'opponent' }, { status: 409 });
const status = (code: number) => () => new Response(null, { status: code });
const offline = () => {
  throw new TypeError('offline');
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('acceptRematch', () => {
  it('gives the new game', async () => {
    const calls = fakeServer({
      'POST /api/games/old/rematch': () => Response.json({ gameId: 'new' }),
    });
    expect(await acceptRematch('old')).toEqual({ ok: true, gameId: 'new' });
    expect(calls).toHaveLength(1);
  });

  it.each([
    ['a request that is over', status(404), 'gone'],
    ['a player at the limit', refused('too-many-games'), 'too-many-games'],
    ['a deleted player', refused('player-gone'), 'player-gone'],
    ['a signed-out player', status(401), 'signed-out'],
    ['an unavailable server', status(503), 'failed'],
    ['no connection', offline, 'failed'],
  ])('says why after %s', async (_, answer, reason) => {
    fakeServer({ 'POST /api/games/old/rematch': answer });
    expect(await acceptRematch('old')).toEqual({ ok: false, reason });
  });
});

describe('declineRematch', () => {
  it.each([
    ['an answer of the server', status(204), 'declined'],
    ['a request that is over', status(404), 'declined'],
    ['a signed-out player', status(401), 'signed-out'],
    ['a failing server', status(500), 'failed'],
    ['no connection', offline, 'failed'],
  ])('gives the outcome after %s', async (_, answer, outcome) => {
    fakeServer({ 'DELETE /api/games/old/rematch': answer });
    expect(await declineRematch('old')).toBe(outcome);
  });
});
