import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { noteSignedIn } from '../data/signedIn';
import { fakeServer } from '../test/fakeServer';
import { HomeScreen } from './HomeScreen';

function show(saved = false) {
  const props = {
    saved,
    onStart: vi.fn(),
    onContinue: vi.fn(),
    onPlayWithSomeone: vi.fn(),
    onSearchLive: vi.fn(),
    onOpenGame: vi.fn(),
    onGames: vi.fn(),
    onFriends: vi.fn(),
    onRules: vi.fn(),
    onProfile: vi.fn(),
  };
  const view = render(<HomeScreen {...props} />);
  return { ...props, ...view };
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const pressed = (name: string) => button(name).getAttribute('aria-pressed');

const names = () =>
  screen.getAllByRole('button').map((each) => each.textContent!.replace('✓ ', ''));

describe('HomeScreen', () => {
  it('starts a game at normal when nothing is chosen', () => {
    const { onStart } = show();
    press('Play against the bot');
    expect(pressed('Normal')).toBe('true');
    expect(onStart).toHaveBeenCalledWith('normal');
  });

  it.each(['Easy', 'Normal', 'Hard'])('starts a game at the chosen level %s', (name) => {
    const { onStart } = show();
    press(name);
    press('Play against the bot');
    expect(onStart).toHaveBeenCalledWith(name.toLowerCase());
  });

  it('remembers the last choice', () => {
    const first = show();
    press('Hard');
    first.unmount();
    show();
    expect(pressed('Hard')).toBe('true');
    expect(pressed('Normal')).toBe('false');
  });

  it('chooses normal when the remembered level is unknown', () => {
    window.localStorage.setItem('fourfold.level', 'expert');
    show();
    expect(pressed('Normal')).toBe('true');
  });

  it('works at normal when the storage throws', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    onTestFinished(() => void vi.restoreAllMocks());

    const { onStart } = show();
    expect(pressed('Normal')).toBe('true');
    press('Hard');
    expect(pressed('Hard')).toBe('true');
    press('Play against the bot');
    expect(onStart).toHaveBeenCalledWith('hard');
    expect(read).toHaveBeenCalled();
    expect(write).toHaveBeenCalled();
  });

  it('offers no Continue without a saved game', () => {
    show();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
  });

  it('continues a saved game', () => {
    const { onContinue } = show(true);
    press('Continue');
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it('shows the level choice, then Play against the bot, then Continue', () => {
    show(true);
    expect(names().slice(0, 5)).toEqual([
      'Easy',
      'Normal',
      'Hard',
      'Play against the bot',
      'Continue',
    ]);
  });

  it('plays with someone', () => {
    const { onPlayWithSomeone } = show();
    press('Play with someone');
    expect(onPlayWithSomeone).toHaveBeenCalledOnce();
  });

  it('lists only the open games where the player is to move and opens one', async () => {
    noteSignedIn(true);
    const endsAt = Date.now() + 600_000;
    const item = { pace: 'live', openedAt: 1, endsAt, yourTurn: false, opponent: 'Cleo' };
    fakeServer({
      'GET /api/me/games': () =>
        Response.json({
          finished: [],
          rematches: [],
          invites: [],
          searches: [],
          open: [
            { ...item, gameId: 'a', opponent: null, endsAt: null, waits: 'link' },
            { ...item, gameId: 'b', opponent: 'Ben', yourTurn: true },
            { ...item, gameId: 'c' },
          ],
        }),
    });
    onTestFinished(() => void vi.unstubAllGlobals());

    const { onOpenGame } = show();

    fireEvent.click(await screen.findByRole('button', { name: /Game with Ben.*Your turn/ }));
    expect(onOpenGame.mock.calls).toEqual([['b']]);
    expect(screen.queryByRole('button', { name: /Waiting for|Game with Cleo/ })).toBeNull();
  });

  it('lists and counts a game whose other player is out of time', async () => {
    noteSignedIn(true);
    const item = { pace: 'relaxed', openedAt: 1, yourTurn: false };
    const past = Date.now() - 1;
    fakeServer({
      'GET /api/me/games': () =>
        Response.json({
          finished: [],
          rematches: [],
          invites: [],
          searches: [],
          open: [
            { ...item, gameId: 'a', opponent: 'Ben', endsAt: past },
            { ...item, gameId: 'b', opponent: 'Cleo', endsAt: null },
            { ...item, gameId: 'c', opponent: null, endsAt: past, waits: 'link' },
          ],
        }),
    });
    onTestFinished(() => void vi.unstubAllGlobals());

    const { onOpenGame } = show();

    fireEvent.click(await screen.findByRole('button', { name: /Game with Ben.*Time is over/ }));
    expect(onOpenGame.mock.calls).toEqual([['a']]);
    expect(button('My games1 game waits for you')).toBeDefined();
    expect(screen.queryByRole('button', { name: /Game with (Cleo|a player)/ })).toBeNull();
  });

  it('adds a game when the time of the other player runs out on the open page', async () => {
    noteSignedIn(true);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });
    const game = { gameId: 'a', pace: 'live', openedAt: 1, yourTurn: false, opponent: 'Ben' };
    const endsAt = Date.now() + 30_000;
    fakeServer({
      'GET /api/me/games': () =>
        Response.json({
          finished: [],
          rematches: [],
          invites: [],
          searches: [],
          open: [{ ...game, endsAt }],
        }),
    });

    show();

    await screen.findByRole('button', { name: 'My games' });
    await act(() => vi.advanceTimersByTimeAsync(40_000));
    expect(button('Game with BenTime is over')).toBeDefined();
    expect(button('My games1 game waits for you')).toBeDefined();
  });

  it('puts what waits above the bot, then the other ways in', async () => {
    noteSignedIn(true);
    const invite = { gameId: 'i', pace: 'live', opponent: 'Dan', askedAt: Date.now() };
    const turn = { gameId: 'b', pace: 'live', openedAt: 1, endsAt: 2, opponent: 'Ben' };
    fakeServer({
      'GET /api/me/games': () =>
        Response.json({
          finished: [],
          rematches: [],
          invites: [{ ...invite, endsAt: Date.now() + 600_000 }],
          searches: [],
          open: [{ ...turn, yourTurn: true }],
        }),
      'GET /api/me/friends': () =>
        Response.json({ friends: [], requests: [{ id: 'r', name: 'Eve' }] }),
    });
    onTestFinished(() => void vi.unstubAllGlobals());

    const { container } = show(true);

    await screen.findByRole('button', { name: /Friends.*1 request/ });
    await screen.findByRole('button', { name: 'Play' });
    expect(names()).toEqual([
      'Play',
      'No thanks',
      'Game with BenYour turn',
      'Easy',
      'Normal',
      'Hard',
      'Play against the bot',
      'Continue',
      'Play with someone',
      'Find an opponent',
      'My games1 game waits for you',
      'Friends1 request waits for you',
      'How to play',
      'Profile',
    ]);
    expect(container.querySelector('header')!.className).toContain('small');
  });

  it('makes the picture small while a search waits', async () => {
    noteSignedIn(true);
    fakeServer({
      'GET /api/me/games': () =>
        Response.json({
          finished: [],
          rematches: [],
          invites: [],
          searches: [{ endsAt: Date.now() + 600_000 }],
          open: [],
        }),
      'GET /api/me/friends': () => Response.json({ friends: [], requests: [] }),
    });
    onTestFinished(() => void vi.unstubAllGlobals());

    const { container } = show();

    await screen.findByText('Looking for an opponent');
    expect(container.querySelector('header')!.className).toContain('small');
  });

  it('keeps the large picture when nothing waits', async () => {
    noteSignedIn(true);
    const calls = fakeServer({
      'GET /api/me/games': () =>
        Response.json({ finished: [], rematches: [], invites: [], searches: [], open: [] }),
      'GET /api/me/friends': () => Response.json({ friends: [], requests: [] }),
    });
    onTestFinished(() => void vi.unstubAllGlobals());

    const { container } = show();

    await waitFor(() => expect(calls).toHaveLength(2));
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    expect(names()).toEqual([
      'Easy',
      'Normal',
      'Hard',
      'Play against the bot',
      'Play with someone',
      'Find an opponent',
      'My games',
      'Friends',
      'How to play',
      'Profile',
    ]);
    expect(container.querySelector('header')!.className).not.toContain('small');
  });

  it('shows who never signed in here only the ways that need no list', () => {
    const { container } = show();
    expect(names()).toEqual([
      'Easy',
      'Normal',
      'Hard',
      'Play against the bot',
      'Play with someone',
      'Find an opponent',
      'How to play',
      'Profile',
    ]);
    expect(container.querySelector('header')!.className).not.toContain('small');
  });

  it.each([
    [1, '1 game waits for you'],
    [2, '2 games wait for you'],
  ])('says that %i of the games wait and leads to them', async (count, text) => {
    noteSignedIn(true);
    const item = { pace: 'live', openedAt: 1, endsAt: Date.now() + 600_000, opponent: 'Ben' };
    const open = Array.from({ length: count + 1 }, (_, index) => ({
      ...item,
      gameId: `${index}`,
      yourTurn: index < count,
    }));
    fakeServer({
      'GET /api/me/games': () =>
        Response.json({ finished: [], rematches: [], invites: [], searches: [], open }),
    });
    onTestFinished(() => void vi.unstubAllGlobals());

    const { onGames } = show();

    fireEvent.click(await screen.findByRole('button', { name: new RegExp(text) }));
    expect(onGames).toHaveBeenCalledOnce();
  });

  it('offers no list of games to who never signed in here', () => {
    show();
    expect(screen.queryByRole('button', { name: /My games/ })).toBeNull();
  });

  it('says so when the games do not load', async () => {
    noteSignedIn(true);
    fakeServer({ 'GET /api/me/games': () => new Response(null, { status: 500 }) });
    onTestFinished(() => void vi.unstubAllGlobals());
    show();
    expect(await screen.findByText('Your games did not load.')).toBeDefined();
  });

  it.each([
    [1, '1 request waits for you'],
    [2, '2 requests wait for you'],
  ])('marks the way to the friends when %i requests wait', async (count, text) => {
    noteSignedIn(true);
    const requests = Array.from({ length: count }, (_, index) => ({ id: `${index}`, name: 'Ben' }));
    fakeServer({ 'GET /api/me/friends': () => Response.json({ friends: [], requests }) });
    onTestFinished(() => void vi.unstubAllGlobals());

    const { onFriends } = show();

    fireEvent.click(await screen.findByRole('button', { name: new RegExp(`Friends.*${text}`) }));
    expect(onFriends).toHaveBeenCalledOnce();
  });

  it('leads to the friends without a mark when no request waits', async () => {
    noteSignedIn(true);
    const calls = fakeServer({
      'GET /api/me/friends': () =>
        Response.json({ friends: [{ id: 'f', name: 'Ben' }], requests: [] }),
    });
    onTestFinished(() => void vi.unstubAllGlobals());

    show();

    await waitFor(() => expect(calls.some((call) => call.path === '/api/me/friends')).toBe(true));
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    expect(button('Friends').textContent).toBe('Friends');
  });

  it('offers no friends to who never signed in here', () => {
    show();
    expect(screen.queryByRole('button', { name: /Friends/ })).toBeNull();
  });

  it('opens the rules', () => {
    const { onRules } = show();
    press('How to play');
    expect(onRules).toHaveBeenCalledOnce();
  });

  it('opens the profile', () => {
    const { onProfile } = show();
    press('Profile');
    expect(onProfile).toHaveBeenCalledOnce();
  });
});
