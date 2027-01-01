import type { FriendLinkItem } from '@fourfold/protocol';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { dropOpenedCode, saveLinkCode, savedLinkCodes } from '../data/friendLink';
import { fakeServer, robin } from '../test/fakeServer';
import { FriendsScreen } from './FriendsScreen';

const DAY = 24 * 60 * 60 * 1000;
const LINK = `${location.origin}${location.pathname}#/friend/sample`;
const signInRoute = '#/signin?returnTo=%23%2Ffriends';

const item = (id: string, over: Partial<FriendLinkItem> = {}): FriendLinkItem => ({
  id,
  name: null,
  madeAt: new Date(2026, 11, 24, 12).getTime(),
  endsAt: Date.now() + 7 * DAY + 60_000,
  joins: 0,
  ...over,
});

type Routes = Parameters<typeof fakeServer>[0];

const done = () => new Response(null, { status: 204 });
const answers = (status: number, body?: unknown) => () =>
  body === undefined ? new Response(null, { status }) : Response.json(body, { status });
const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const says = (text: string) => screen.findByText(text);
const heading = (name: string) => screen.findByRole('heading', { name });
const share = (value: unknown) =>
  Object.defineProperty(navigator, 'share', { value, configurable: true });
const clipboard = (writeText: (text: string) => Promise<void>) =>
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

function showFriends(extra: Routes = {}, links: FriendLinkItem[] = []) {
  const server = { links };
  const calls = fakeServer({
    'GET /api/me': () => Response.json(robin),
    'GET /api/me/friends': () => Response.json({ friends: [], requests: [] }),
    'GET /api/me/friend-links': () => Response.json({ links: server.links }),
    'POST /api/me/friend-links': () => {
      server.links = [item('a')];
      return Response.json({ id: 'a', code: 'sample', endsAt: Date.now() + 7 * DAY });
    },
    ...extra,
  });
  render(<FriendsScreen onHome={vi.fn()} />);
  return { server, calls };
}

function showLink(extra: Routes = {}, hash = '#/friend/sample') {
  const calls = fakeServer({
    'GET /api/me': () => Response.json(robin),
    'GET /api/me/friends': () => Response.json({ friends: [], requests: [] }),
    'GET /api/me/friend-links': () => Response.json({ links: [] }),
    'GET /api/me/games': () =>
      Response.json({ open: [], finished: [], rematches: [], invites: [], searches: [] }),
    'POST /api/friend-link/open': () => Response.json({ state: 'ask', name: 'Ana' }),
    'POST /api/friend-link/accept': done,
    ...extra,
  });
  window.location.hash = hash;
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  return calls;
}

afterEach(() => {
  dropOpenedCode();
  sessionStorage.clear();
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(navigator, 'clipboard');
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Add a friend', () => {
  it('shows no list without links', async () => {
    showFriends();
    expect(await says('No friends yet.')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Your links' })).toBeNull();
  });

  it('makes a link, keeps its code and shares it at once', async () => {
    const shared = vi.fn(async () => {});
    share(shared);
    showFriends();

    await press('Add a friend');

    expect(await says('Link shared. Who opens it can become your friend.')).toBeDefined();
    expect(shared).toHaveBeenCalledWith({ text: 'Be my friend on Fourfold', url: LINK });
    expect(savedLinkCodes(robin.id)).toEqual({ a: 'sample' });
  });

  it('copies without a share sheet, and shows the link when that fails', async () => {
    let fails = false;
    const write = vi.fn(async () => {
      if (fails) throw new Error('denied');
    });
    clipboard(write);
    showFriends();

    await press('Add a friend');
    expect(await says('Link copied. Send it to your friend.')).toBeDefined();
    expect(write).toHaveBeenCalledWith(LINK);

    fails = true;
    await press('Add a friend');
    expect(await says(LINK)).toBeDefined();

    fails = false;
    write.mockClear();
    await press('Copy');
    expect(await says('Link copied. Send it to your friend.')).toBeDefined();
    expect(write).toHaveBeenCalledWith(LINK);
  });

  it('copies the link when the phone refuses to share after the answer', async () => {
    share(vi.fn(() => Promise.reject(new DOMException('no tap', 'NotAllowedError'))));
    const write = vi.fn(async () => {});
    clipboard(write);
    showFriends();

    await press('Add a friend');

    expect(await says('Link copied. Send it to your friend.')).toBeDefined();
    expect(write).toHaveBeenCalledWith(LINK);
  });

  it.each([
    ['is at the limit', 409, 'You have 5 links that work. Stop one first.'],
    ['fails', 500, 'Could not make the link. Try again.'],
  ])('says so when the request %s', async (_, status, text) => {
    showFriends({ 'POST /api/me/friend-links': answers(status) });
    await press('Add a friend');
    expect(await says(text)).toBeDefined();
  });

  it('leads to the sign-in when the session ended', async () => {
    showFriends({ 'POST /api/me/friend-links': answers(401) });
    await press('Add a friend');
    await waitFor(() => expect(window.location.hash).toBe(signInRoute));
  });
});

describe('Your links', () => {
  it('has a row per link with its title, time left and joins', async () => {
    showFriends({}, [
      item('a', { name: 'Choir', joins: 2 }),
      item('b', { endsAt: Date.now() + 5.5 * 60 * 60 * 1000, joins: 1 }),
    ]);

    expect(await says('Choir')).toBeDefined();
    expect(screen.getByText('Link of 24 December')).toBeDefined();
    expect(screen.getByText('7 days left · 2 friends joined')).toBeDefined();
    expect(screen.getByText('5 hours left · 1 friend joined')).toBeDefined();
  });

  it('cannot share a link that this device did not make, and says so', async () => {
    saveLinkCode(robin.id, 'a', 'sample');
    const shared = vi.fn(async () => {});
    share(shared);
    showFriends({}, [item('a', { name: 'Here' }), item('b', { name: 'There' })]);

    await press('Actions for There');
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
    expect(
      screen.getAllByText('Made on another device, so you cannot share it here.'),
    ).toHaveLength(1);
    await press('Actions for There');
    await press('Actions for Here');
    await press('Share');

    expect(shared).toHaveBeenCalledWith({ text: 'Be my friend on Fourfold', url: LINK });
  });

  it('renames a link', async () => {
    const { calls } = showFriends({ 'PATCH /api/me/friend-links/a': done }, [
      item('a', { name: 'Team' }),
    ]);

    await press('Actions for Team');
    await press('Rename');
    const input = screen.getByRole('textbox', { name: 'Name, only for you' });
    expect(input.getAttribute('maxlength')).toBe('30');
    fireEvent.change(input, { target: { value: ' Choir ' } });
    await press('Save');

    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ name: 'Choir' });
  });

  it.each([
    ['is over', 404, 'That link is over.'],
    ['fails', 500, 'Could not extend the link. Try again.'],
  ])('says so when 7 more days %s', async (_, status, text) => {
    const { calls } = showFriends({ 'POST /api/me/friend-links/a/extend': answers(status) }, [
      item('a', { name: 'Team' }),
    ]);

    await press('Actions for Team');
    await press('7 more days');

    expect(await says(text)).toBeDefined();
    expect(calls.some((call) => call.path === '/api/me/friend-links/a/extend')).toBe(true);
  });

  it('loads the list again after 7 more days', async () => {
    const { server } = showFriends(
      {
        'POST /api/me/friend-links/a/extend': () => {
          server.links = [item('a', { name: 'Team', endsAt: Date.now() + 14 * DAY + 60_000 })];
          return done();
        },
      },
      [item('a', { name: 'Team', endsAt: Date.now() + 2 * DAY + 60_000 })],
    );
    expect(await says('2 days left · 0 friends joined')).toBeDefined();

    await press('Actions for Team');
    await press('7 more days');

    expect(await says('14 days left · 0 friends joined')).toBeDefined();
  });

  it('says so when the list does not load, and loads it again', async () => {
    let fails = true;
    showFriends({
      'GET /api/me/friend-links': () =>
        fails ? answers(500)() : Response.json({ links: [item('a', { name: 'Team' })] }),
    });
    expect((await screen.findByRole('alert')).textContent).toBe('Your links did not load.');
    fails = false;

    await press('Try again');

    expect(await says('Team')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('leads to the sign-in when the session ended at a load of the links', async () => {
    showFriends({ 'GET /api/me/friend-links': answers(401) });
    await press('Try again');
    await waitFor(() => expect(window.location.hash).toBe(signInRoute));
  });

  it('forgets the code of a link that the list no longer has', async () => {
    saveLinkCode(robin.id, 'a', 'sample');
    saveLinkCode(robin.id, 'b', 'other');
    showFriends({}, [item('b', { name: 'Choir' })]);

    expect(await says('Choir')).toBeDefined();
    expect(savedLinkCodes(robin.id)).toEqual({ b: 'other' });
  });

  it('keeps the codes when the list does not load', async () => {
    saveLinkCode(robin.id, 'a', 'sample');
    showFriends({ 'GET /api/me/friend-links': answers(500) });

    expect(await screen.findByRole('alert')).toBeDefined();
    expect(savedLinkCodes(robin.id)).toEqual({ a: 'sample' });
  });

  it('asks once before it stops a link', async () => {
    const { server, calls } = showFriends(
      {
        'DELETE /api/me/friend-links/a': () => {
          server.links = [item('b', { name: 'Choir' })];
          return done();
        },
      },
      [item('a', { name: 'Team' }), item('b', { name: 'Choir' })],
    );

    await press('Actions for Team');
    await press('Stop');
    await press('Keep');
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
    await press('Actions for Team');
    await press('Stop');
    await press('Stop link');

    await waitFor(() => expect(screen.queryByText('Team')).toBeNull());
    expect(screen.getByText('Choir')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Stop all links' })).toBeNull();
  });

  it('asks once before it stops all links', async () => {
    const { server, calls } = showFriends(
      {
        'DELETE /api/me/friend-links': () => {
          server.links = [];
          return done();
        },
      },
      [item('a'), item('b')],
    );

    await press('Stop all links');
    await press('Keep');
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
    await press('Stop all links');
    await press('Stop links');

    expect(await says('All your links are stopped.')).toBeDefined();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Your links' })).toBeNull());
  });

  it('lets a link go when it ends while the list is open', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    showFriends({}, [item('a', { name: 'Team', endsAt: Date.now() + 90_000 })]);
    for (let i = 0; i < 5; i += 1) await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText('Team')).toBeDefined();

    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.getByText('Team')).toBeDefined();
    await act(() => vi.advanceTimersByTimeAsync(30_000));

    expect(screen.queryByText('Team')).toBeNull();
  });
});

describe('the screen behind a friend link', () => {
  it('takes the code out of the address, and Accept leads to Friends', async () => {
    const calls = showLink();

    expect(await heading('Ana wants to be friends')).toBeDefined();
    expect(window.location.hash).toBe('#/friend');
    await press('Accept');

    expect(await heading('Friends')).toBeDefined();
    expect(window.location.hash).toBe('#/friends');
    expect(calls.find((call) => call.path === '/api/friend-link/accept')?.body).toEqual({
      code: 'sample',
    });
    expect(sessionStorage.getItem('fourfold.friendLink')).toBeNull();
  });

  it('accepts nothing on No thanks', async () => {
    const calls = showLink();

    await press('No thanks');

    expect(await heading('Fourfold')).toBeDefined();
    expect(calls.some((call) => call.path === '/api/friend-link/accept')).toBe(false);
    expect(sessionStorage.getItem('fourfold.friendLink')).toBeNull();
  });

  it.each([
    [answers(404), 'This friend link is over. Ask your friend for a new one.'],
    [answers(429), 'Too many links that did not work. Try again in an hour.'],
    [answers(200, { state: 'own' }), 'This is your own link. Send it to a friend.'],
    [answers(200, { state: 'friends', name: 'Ana' }), 'You and Ana are already friends.'],
    [answers(200, { state: 'full', name: 'Ana', player: 'you' }), 'You already have 100 friends.'],
    [
      answers(200, { state: 'full', name: 'Ana', player: 'opponent' }),
      'Ana already has 100 friends.',
    ],
  ])('has its own text for each answer of open: %#', async (answer, text) => {
    showLink({ 'POST /api/friend-link/open': answer });

    expect(await says(text)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    await press('Go to Friends');
    expect(await heading('Friends')).toBeDefined();
  });

  it('opens again after a failed load', async () => {
    let fails = true;
    showLink({
      'POST /api/friend-link/open': () =>
        fails ? answers(500)() : Response.json({ state: 'ask', name: 'Ana' }),
    });
    expect(await says('The link did not load.')).toBeDefined();
    fails = false;

    await press('Try again');

    expect(await heading('Ana wants to be friends')).toBeDefined();
  });

  it.each([
    [answers(404), 'This friend link is over. Ask your friend for a new one.'],
    [answers(409, { error: 'own-link' }), 'This is your own link. Send it to a friend.'],
    [answers(409, { error: 'already-friends' }), 'You and Ana are already friends.'],
    [
      answers(409, { error: 'too-many-friends', player: 'opponent' }),
      'Ana already has 100 friends.',
    ],
    [answers(500), 'That did not work. Try again.'],
  ])('says so when Accept does not work: %#', async (answer, text) => {
    showLink({ 'POST /api/friend-link/accept': answer });

    await press('Accept');

    expect(await says(text)).toBeDefined();
  });

  it('keeps the code through the sign-in of a person without an account', async () => {
    let signedIn = false;
    let named = false;
    const player = () => Response.json({ ...robin, nameChosen: named });
    const calls = showLink({
      'GET /api/auth/config': () => Response.json({ dev: false, google: true }),
      'GET /api/me': () => (signedIn ? player() : answers(401)()),
      'PATCH /api/me': () => {
        named = true;
        return player();
      },
    });

    const google = await screen.findByRole('link', { name: 'Continue with Google' });
    expect(window.location.hash).toBe('#/signin?returnTo=%23%2Ffriend');
    expect(google.getAttribute('href')).not.toContain('sample');
    expect(calls.some((call) => call.path.startsWith('/api/friend-link/'))).toBe(false);

    cleanup();
    signedIn = true;
    window.location.hash = '#/signin?returnTo=%23%2Ffriend';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));

    await press('Accept');
    expect(await heading('Friends')).toBeDefined();
    expect(calls.find((call) => call.path === '/api/friend-link/accept')?.body).toEqual({
      code: 'sample',
    });
  });

  it('goes to Friends without an opened link', async () => {
    showLink({}, '#/friend');

    expect(await heading('Friends')).toBeDefined();
  });
});
