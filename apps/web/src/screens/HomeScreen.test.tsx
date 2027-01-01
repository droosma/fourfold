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
    const names = screen.getAllByRole('button').map((each) => each.textContent!.replace('✓ ', ''));
    expect(names.slice(0, 5)).toEqual([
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

  it('lists the open games of a player who signed in here and opens one', async () => {
    noteSignedIn(true);
    const item = { pace: 'live', openedAt: 1, endsAt: null, yourTurn: false, opponent: null };
    fakeServer({
      'GET /api/me/games': () =>
        Response.json({
          finished: [],
          rematches: [],
          invites: [],
          searches: [],
          open: [
            { ...item, gameId: 'a', waits: 'link' },
            { ...item, gameId: 'b', opponent: 'Ben', yourTurn: true, endsAt: 2 },
          ],
        }),
    });
    onTestFinished(() => void vi.unstubAllGlobals());

    const { onOpenGame } = show();

    fireEvent.click(await screen.findByRole('button', { name: /Waiting for someone/ }));
    fireEvent.click(screen.getByRole('button', { name: /Game with Ben.*Your turn/ }));
    expect(onOpenGame.mock.calls).toEqual([['a'], ['b']]);
  });

  it.each([
    [1, '1 game waits for you'],
    [2, '2 games wait for you'],
  ])('says that %i of the games wait and leads to them', async (count, text) => {
    noteSignedIn(true);
    const item = { pace: 'live', openedAt: 1, endsAt: 2, opponent: 'Ben' };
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
