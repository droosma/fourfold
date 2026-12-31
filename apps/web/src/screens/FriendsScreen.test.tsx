import type { MyFriends } from '@fourfold/protocol';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { fakeServer, robin } from '../test/fakeServer';
import { fakePush, PUSH_KEY } from '../test/fakePush';
import { FriendsScreen } from './FriendsScreen';

const ben = { id: 'b', name: 'Ben' };
const cleo = { id: 'c', name: 'Cleo' };
const dan = { id: 'd', name: 'Dan' };

const signInRoute = '#/signin?returnTo=%23%2Ffriends';

function show(start: Partial<MyFriends> = {}, extra: Parameters<typeof fakeServer>[0] = {}) {
  const server = { lists: { friends: [], requests: [], ...start } as MyFriends };
  const calls = fakeServer({
    'GET /api/me': () => Response.json(robin),
    'GET /api/me/friends': () => Response.json(server.lists),
    'GET /api/me/friend-links': () => Response.json({ links: [] }),
    ...extra,
  });
  const onHome = vi.fn();
  render(<FriendsScreen onHome={onHome} />);
  return { server, calls, onHome };
}

const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const names = (region: string) =>
  within(screen.getByRole('region', { name: region }))
    .queryAllByRole('listitem')
    .map((row) => row.querySelector('strong')!.textContent);
const says = (text: string) => screen.findByText(text);
const done = () => new Response(null, { status: 204 });
const answers = (status: number, body?: unknown) => () =>
  body === undefined ? new Response(null, { status }) : Response.json(body, { status });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('FriendsScreen', () => {
  it('says that there are no friends and shows no requests', async () => {
    show();
    expect(await says('No friends yet.')).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Requests' })).toBeNull();
  });

  it('offers notifications', async () => {
    fakePush();
    show({}, { 'GET /api/push': () => Response.json({ publicKey: PUSH_KEY }) });
    expect(await screen.findByRole('button', { name: 'Turn on notifications' })).toBeDefined();
  });

  it('shows one friend', async () => {
    show({ friends: [ben] });
    await screen.findByRole('region', { name: 'Your friends' });
    expect(names('Your friends')).toEqual(['Ben']);
  });

  it('marks each friend with words, in the order of the server', async () => {
    show({
      friends: [{ ...ben, presence: 'online' }, { ...cleo, presence: 'in-game' }, dan],
    });
    const list = await screen.findByRole('region', { name: 'Your friends' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('strong')!.nextSibling!.textContent)).toEqual([
      'Online',
      'In a game',
      'Away',
    ]);
    expect(names('Your friends')).toEqual(['Ben', 'Cleo', 'Dan']);
  });

  it('shows within a minute that a friend came online', async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const { server } = show({ friends: [ben] });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText('Away')).toBeDefined();

    server.lists = { friends: [{ ...ben, presence: 'online' }], requests: [] };
    await act(() => vi.advanceTimersByTimeAsync(30_000));

    expect(screen.getByText('Online')).toBeDefined();
  });

  it('shows the requests and many friends', async () => {
    show({ friends: [ben, cleo], requests: [dan] });
    await screen.findByRole('region', { name: 'Requests' });
    expect(names('Requests')).toEqual(['Dan']);
    expect(names('Your friends')).toEqual(['Ben', 'Cleo']);
  });

  it('accepts a request and shows the new friend', async () => {
    const { server, calls } = show(
      { requests: [dan] },
      {
        'POST /api/me/friends/d': () => {
          server.lists = { friends: [dan], requests: [] };
          return done();
        },
      },
    );
    await press('Accept Dan');
    expect(await says('You and Dan are friends.')).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Requests' })).toBeNull();
    expect(names('Your friends')).toEqual(['Dan']);
    expect(calls.some((call) => call.method === 'POST')).toBe(true);
  });

  it('declines a request', async () => {
    const { server } = show(
      { requests: [dan] },
      {
        'DELETE /api/me/friends/d': () => {
          server.lists = { friends: [], requests: [] };
          return done();
        },
      },
    );
    await press('No thanks, Dan');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Requests' })).toBeNull());
    expect(names('Your friends')).toEqual([]);
  });

  it('asks once before it ends a friendship', async () => {
    const { server, calls } = show(
      { friends: [ben, cleo] },
      {
        'DELETE /api/me/friends/b': () => {
          server.lists = { friends: [cleo], requests: [] };
          return done();
        },
      },
    );
    await press('End friendship with Ben');
    expect(screen.getByText('End your friendship with Ben?')).toBeDefined();
    await press('Keep');
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);

    await press('End friendship with Ben');
    await press('End friendship');
    await waitFor(() => expect(names('Your friends')).toEqual(['Cleo']));
  });

  it.each([
    ['is over', answers(404), 'This friend request is over.'],
    [
      'meets your limit',
      answers(409, { error: 'too-many-friends', player: 'you' }),
      'You already have 100 friends.',
    ],
    [
      'meets the limit of the other player',
      answers(409, { error: 'too-many-friends', player: 'opponent' }),
      'Dan already has 100 friends.',
    ],
    ['fails', answers(500), 'Could not accept Dan. Try again.'],
  ])('says so when an accept %s', async (_, answer, text) => {
    show({ requests: [dan] }, { 'POST /api/me/friends/d': answer });
    await press('Accept Dan');
    expect(await says(text)).toBeDefined();
  });

  it('says so when a decline fails', async () => {
    show({ requests: [dan] }, { 'DELETE /api/me/friends/d': answers(500) });
    await press('No thanks, Dan');
    expect(await says('Could not answer Dan. Try again.')).toBeDefined();
    expect(names('Requests')).toEqual(['Dan']);
  });

  it('says so when the end of a friendship fails', async () => {
    show({ friends: [ben] }, { 'DELETE /api/me/friends/b': answers(500) });
    await press('End friendship with Ben');
    await press('End friendship');
    expect(await says('Could not end the friendship with Ben. Try again.')).toBeDefined();
    expect(names('Your friends')).toEqual(['Ben']);
  });

  it('offers to try again after a failed load', async () => {
    let fails = true;
    show(
      {},
      {
        'GET /api/me/friends': () =>
          fails ? answers(500)() : Response.json({ friends: [ben], requests: [] }),
      },
    );
    expect((await screen.findByRole('alert')).textContent).toBe('Your friends did not load.');
    fails = false;
    await press('Try again');
    await waitFor(() => expect(names('Your friends')).toEqual(['Ben']));
  });

  it('leads to the sign-in when the session ended at a load', async () => {
    show({}, { 'GET /api/me/friends': answers(401) });
    await press('Try again');
    await waitFor(() => expect(window.location.hash).toBe(signInRoute));
  });

  it('keeps the friends when a later load fails', async () => {
    let fails = false;
    show(
      {},
      {
        'GET /api/me/friends': () =>
          fails ? answers(500)() : Response.json({ friends: [ben], requests: [] }),
      },
    );
    await screen.findByRole('region', { name: 'Your friends' });
    fails = true;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect((await screen.findByRole('alert')).textContent).toBe('Your friends did not load.');
    expect(names('Your friends')).toEqual(['Ben']);
  });

  it('loads again when the page comes back', async () => {
    const { server } = show({ friends: [ben] });
    await screen.findByRole('region', { name: 'Your friends' });
    server.lists = { friends: [ben], requests: [dan] };
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(await screen.findByRole('button', { name: 'Accept Dan' })).toBeDefined();
  });

  it.each([
    ['an accept', 'Accept Dan', 'POST /api/me/friends/d'],
    ['a decline', 'No thanks, Dan', 'DELETE /api/me/friends/d'],
  ])('leads to the sign-in when the session ended at %s', async (_, name, route) => {
    show({ requests: [dan] }, { [route]: answers(401) });
    await press(name);
    await waitFor(() => expect(window.location.hash).toBe(signInRoute));
  });

  it('sends a signed-out player to the sign-in', async () => {
    fakeServer({ 'GET /api/me': answers(401) });
    render(<FriendsScreen onHome={vi.fn()} />);
    await waitFor(() => expect(window.location.hash).toBe(signInRoute));
  });

  it('says that the server is away and leads Home', async () => {
    fakeServer({ 'GET /api/me': answers(500) });
    const onHome = vi.fn();
    render(<FriendsScreen onHome={onHome} />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeDefined();
    await press('Home');
    expect(onHome).toHaveBeenCalledOnce();
  });
});
