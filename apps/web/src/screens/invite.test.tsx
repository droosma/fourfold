import { newGame, viewFor } from '@fourfold/engine';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { rememberInvite, sentInvite } from '../data/invite';
import { noteSignedIn } from '../data/signedIn';
import { stubWebSocket } from '../data/test-socket';
import type { FakeSocket } from '../data/test-socket';
import { fakeServer, robin } from '../test/fakeServer';

let sockets: FakeSocket[];
const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const signedIn = () => Response.json(robin);
const friends = () => Response.json({ friends: [{ id: 'f1', name: 'Ben' }], requests: [] });
const made =
  (gameId = 'abc') =>
  () =>
    Response.json({ gameId }, { status: 201 });
const refused = (status: number, error: string, gameId?: string) => () =>
  Response.json({ error, gameId }, { status });

const openGame = {
  gameId: 'abc',
  pace: 'relaxed',
  openedAt: Date.now(),
  opponent: null,
  yourTurn: false,
  endsAt: Date.now() + 3 * 24 * 60 * 60 * 1000,
  waits: 'link',
};
const myGames =
  (lists: { open?: unknown[]; invites?: unknown[] } = {}) =>
  () =>
    Response.json({ open: [], finished: [], rematches: [], invites: [], searches: [], ...lists });

type Routes = Parameters<typeof fakeServer>[0];

function show(hash: string, routes: Routes = {}) {
  const calls = fakeServer({
    'GET /api/me': signedIn,
    'GET /api/me/friends': friends,
    'GET /api/me/games': myGames(),
    'POST /api/games': made(),
    ...routes,
  });
  window.location.hash = hash;
  render(<App />);
  return calls;
}

async function join() {
  await waitFor(() => expect(sockets.length).toBeGreaterThan(0));
  const socket = sockets.at(-1)!;
  socket.open();
  socket.receive({ type: 'joined', seat: 0, gameId: 'abc', pace: 'live', opponentName: null });
  return socket;
}

const invited = (endsAt = Date.now() + 10 * 60_000) =>
  rememberInvite({ gameId: 'abc', friendshipId: 'f1', name: 'Ben', pace: 'live', endsAt });

beforeEach(() => {
  sockets = stubWebSocket();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('invite a friend', () => {
  it('invites from Friends in two taps and names the friend on the waiting screen', async () => {
    const calls = show('#/friends');
    await press('Play with Ben');
    await press('Anytime');
    await waitFor(() => expect(window.location.hash).toBe('#/game/abc'));
    await join();
    expect(await heading('Waiting for Ben')).toBeDefined();
    expect(screen.queryByRole('button', { name: /the link/ })).toBeNull();
    expect(calls.find((call) => call.method === 'POST')!.body).toEqual({
      friendshipId: 'f1',
      pace: 'relaxed',
    });
  });

  it('invites from Play with someone with the chosen kind of game', async () => {
    const calls = show('#/new');
    await press('Invite Ben');
    await join();
    expect(await heading('Waiting for Ben')).toBeDefined();
    expect(screen.getByText(/The invite ends in (9|10) minutes\./)).toBeDefined();
    expect(calls.find((call) => call.method === 'POST')!.body).toEqual({
      friendshipId: 'f1',
      pace: 'live',
    });
  });

  it('leads to the open invite instead of a second game', async () => {
    const calls = show('#/new', {
      'POST /api/games': refused(409, 'already-invited', 'abc'),
      'GET /api/me/games': myGames({ open: [openGame] }),
    });
    await press('Invite Ben');
    await join();
    expect(await heading('Waiting for Ben')).toBeDefined();
    expect(sentInvite('abc')).toMatchObject({ pace: 'relaxed', endsAt: openGame.endsAt });
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('says to answer first when the friend asked', async () => {
    const theirs = { gameId: 'abc', pace: 'live', opponent: 'Ben', askedAt: 1, endsAt: 2 };
    show('#/new', {
      'POST /api/games': refused(409, 'already-invited', 'abc'),
      'GET /api/me/games': myGames({ invites: [theirs] }),
    });
    await press('Invite Ben');
    expect(
      await screen.findByText('Ben invites you already. Answer that invite first.'),
    ).toBeDefined();
    expect(window.location.hash).toBe('#/new');
  });

  it.each([
    [refused(404, 'not-a-friend'), 'Ben is not your friend anymore.'],
    [refused(409, 'too-many-games'), 'You have too many open games. Finish or cancel one first.'],
    [refused(500, 'broken'), 'Could not send the invite. Try again.'],
  ])('says why no invite went out', async (answer, text) => {
    show('#/friends', { 'POST /api/games': answer });
    await press('Play with Ben');
    await press('Live');
    expect(await screen.findByText(text)).toBeDefined();
    expect(sentInvite('abc')).toBeNull();
    await press('Back');
    expect(await screen.findByRole('button', { name: 'Play with Ben' })).toBeDefined();
  });

  it('takes the invite back, also when the game ends before the answer', async () => {
    let answer: (response: Response) => void = () => {};
    invited();
    show('#/game/abc', {
      'DELETE /api/games/abc/invite': () => new Promise<Response>((resolve) => (answer = resolve)),
    });
    const socket = await join();
    await press('Cancel invite');
    act(() => socket.receive({ type: 'error', code: 'expired', message: 'over' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Waiting for Ben' })).toBeDefined();
    expect(screen.queryByText('The invite is over.')).toBeNull();
    answer(new Response(null, { status: 204 }));
    expect(await heading('Fourfold')).toBeDefined();
    expect(sentInvite('abc')).toBeNull();
  });

  it.each([
    ['invite-declined', 'Ben cannot play now.'],
    ['invite-expired', 'Ben did not answer.'],
  ] as const)('tells the one who waits after %s, and can invite again', async (code, text) => {
    invited();
    show('#/game/abc', { 'POST /api/games': made('def') });
    const socket = await join();
    socket.receive({ type: 'error', code, message: 'over' });
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    await press('Invite Ben again');
    await waitFor(() => expect(window.location.hash).toBe('#/game/def'));
    expect(sentInvite('abc')).toBeNull();
  });

  it('forgets the old invite when the same friend is invited again from Friends', async () => {
    invited();
    show('#/friends', { 'POST /api/games': made('def') });
    await press('Play with Ben');
    await press('Anytime');
    await waitFor(() => expect(sentInvite('def')).not.toBeNull());
    expect(sentInvite('abc')).toBeNull();
  });

  it('drops invites that are over before it counts the ones to keep', () => {
    const later = Date.now() + 60_000;
    const remember = (gameId: string, endsAt: number) =>
      rememberInvite({ gameId, friendshipId: gameId, name: 'Ben', pace: 'relaxed', endsAt });
    remember('open', later);
    for (let i = 0; i < 10; i++) remember(`over${i}`, Date.now() - 1);
    expect(sentInvite('open')).not.toBeNull();
    expect(sentInvite('over8')).toBeNull();
  });

  it.each([
    ['before', 60_000, 'The invite is over.'],
    ['after', -1, 'Ben did not answer.'],
  ])('says why an invite that expired %s its end time is gone', async (_, left, text) => {
    invited(Date.now() + left);
    show('#/game/abc');
    const socket = await join();
    socket.receive({ type: 'error', code: 'expired', message: 'over' });
    expect((await screen.findByRole('alert')).textContent).toBe(text);
  });

  it('keeps the invite when it cannot be taken back', async () => {
    invited();
    show('#/game/abc', {
      'DELETE /api/games/abc/invite': () => new Response(null, { status: 500 }),
    });
    await join();
    await press('Cancel invite');
    expect(await screen.findByText('Could not cancel. Try again.')).toBeDefined();
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel invite' });
    expect(button.disabled).toBe(false);
    expect(sentInvite('abc')).not.toBeNull();
  });

  it('asks to sign in again when the session ends before the cancel', async () => {
    invited();
    show('#/game/abc', {
      'DELETE /api/games/abc/invite': () => new Response(null, { status: 401 }),
    });
    await join();
    await press('Cancel invite');
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/signin/));
    expect(sentInvite('abc')).not.toBeNull();
  });

  it('asks to sign in again when the session ends before the invite', async () => {
    show('#/new', { 'POST /api/games': () => new Response(null, { status: 401 }) });
    await press('Invite Ben');
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/signin/));
  });

  it('says on Play with someone that the friends did not load', async () => {
    show('#/new', { 'GET /api/me/friends': () => new Response(null, { status: 500 }) });
    expect(await screen.findByText('Your friends did not load.')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Get a link' })).toBeDefined();
  });

  it('moves the focus with the choice and drops the old message', async () => {
    show('#/friends', { 'POST /api/games': refused(500, 'broken') });
    await press('Play with Ben');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Live' }));
    await press('Live');
    await screen.findByText('Could not send the invite. Try again.');
    await press('Back');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Play with Ben' }));
    await press('Play with Ben');
    expect(screen.queryByText('Could not send the invite. Try again.')).toBeNull();
  });

  it('forgets the invite when the game starts', async () => {
    invited();
    show('#/game/abc');
    const socket = await join();
    socket.receive({
      type: 'state',
      view: viewFor(newGame('invite', 0), 0),
      seats: [
        { name: 'Robin', connected: true },
        { name: 'Ben', connected: true },
      ],
      deadline: 0,
      msLeft: 60_000,
    });
    await screen.findByRole('heading', { name: 'Game' });
    await waitFor(() => expect(sentInvite('abc')).toBeNull());
  });

  it('names the friend in My games and leaves the game off Home', async () => {
    invited();
    const endsAt = Date.now() + 60_000;
    const invite = { gameId: 'def', opponent: 'Cleo', pace: 'live', askedAt: Date.now(), endsAt };
    show('#/', { 'GET /api/me/games': myGames({ open: [openGame], invites: [invite] }) });
    localStorage.setItem('fourfold.signedIn', '1');
    window.location.hash = '#/games';
    expect(await screen.findByText('Waiting for Ben')).toBeDefined();
    expect(screen.queryByRole('button', { name: /the link/ })).toBeNull();
    await press('Home');
    expect(await screen.findByText('Cleo invites you')).toBeDefined();
    expect(screen.queryByText(/Waiting for Ben/)).toBeNull();
  });

  it('takes the invite back from My games', async () => {
    invited();
    show('#/games', {
      'GET /api/me/games': myGames({ open: [openGame] }),
      'DELETE /api/games/abc/invite': () => new Response(null, { status: 204 }),
    });
    await press('Cancel invite');
    expect(screen.getByText('Ben can then no longer join.')).toBeDefined();
    await press('Stop game');
    await waitFor(() => expect(sentInvite('abc')).toBeNull());
    expect(screen.queryByRole('button', { name: /the link|Cancel game/ })).toBeNull();
  });

  it('forgets the invites at sign-out', async () => {
    invited();
    show('#/profile', {
      'GET /api/me/stats': () => new Response(null, { status: 500 }),
      'POST /api/auth/signout': () => new Response(null, { status: 204 }),
    });
    await press('Sign out');
    await waitFor(() => expect(sentInvite('abc')).toBeNull());
  });

  it('names the friend of an invite that another device sent', async () => {
    const open = [{ ...openGame, invited: 'Ben' }];
    show('#/game/abc', { 'GET /api/me/games': myGames({ open }) });
    await join();
    expect(await heading('Waiting for Ben')).toBeDefined();
    expect(screen.queryByRole('button', { name: /the link/ })).toBeNull();
  });

  it('names the friend of another device in My games', async () => {
    noteSignedIn(true);
    const open = [{ ...openGame, invited: 'Ben' }];
    show('#/games', { 'GET /api/me/games': myGames({ open }) });
    expect(await screen.findByRole('button', { name: /Waiting for Ben/ })).toBeDefined();
    expect(screen.queryByRole('button', { name: /the link/ })).toBeNull();
  });
});
