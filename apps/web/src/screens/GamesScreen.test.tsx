import type { FinishedGameItem, OpenGameItem } from '@fourfold/protocol';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeServer, robin } from '../test/fakeServer';
import { GamesScreen } from './GamesScreen';

const HOUR = 3_600_000;
const open = (gameId: string, rest: Partial<OpenGameItem> = {}): OpenGameItem => ({
  gameId,
  pace: 'relaxed',
  openedAt: 1,
  opponent: gameId,
  yourTurn: false,
  endsAt: Date.now() + 5 * HOUR + 1000,
  ...rest,
});
const finished = (gameId: string, rest: Partial<FinishedGameItem> = {}): FinishedGameItem => ({
  gameId,
  endedAt: 1,
  pace: 'live',
  opponent: gameId,
  outcome: 'won',
  reason: 'completed',
  scores: [42, 30],
  ...rest,
});

function show(answer: () => Response, extra: Parameters<typeof fakeServer>[0] = {}) {
  const calls = fakeServer({
    'GET /api/me': () => Response.json(robin),
    'GET /api/me/games': answer,
    ...extra,
  });
  const props = { onHome: vi.fn(), onOpenGame: vi.fn() };
  render(<GamesScreen {...props} />);
  return { ...props, calls };
}

const list = (lists: { open?: OpenGameItem[]; finished?: FinishedGameItem[] }) => () =>
  Response.json({ open: [], finished: [], ...lists });
const rows = (name: string) =>
  within(screen.getByRole('region', { name }))
    .getAllByRole('listitem')
    .map((row) => row.textContent);
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GamesScreen', () => {
  it('puts the games that wait for you on top, the least time first', async () => {
    show(
      list({
        open: [
          open('Ben', { endsAt: Date.now() + HOUR }),
          open('Cleo', { yourTurn: true, endsAt: Date.now() + 50 * HOUR + 1000 }),
          open('Dan', { yourTurn: true, pace: 'live', endsAt: Date.now() - 1 }),
        ],
      }),
    );
    await screen.findByRole('region', { name: 'Open' });
    expect(rows('Open')).toEqual([
      'DanYour turnLive · Time is over',
      'CleoYour turnAnytime · 2 days 2 hours left',
      expect.stringMatching(/^BenTheir turnAnytime · .* left$/),
    ]);
  });

  it('shows the finished games with both scores below the open ones', async () => {
    show(
      list({
        open: [open('Ben')],
        finished: [
          finished('Cleo'),
          finished('Dan', { outcome: 'lost', reason: 'resign', scores: [3, 9] }),
          finished('x', { opponent: null, outcome: 'draw', pace: 'relaxed' }),
        ],
      }),
    );
    await screen.findByRole('region', { name: 'Finished' });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Open',
      'Finished',
    ]);
    expect(rows('Finished')).toEqual([
      'Won against Cleo42 – 30Live',
      'Lost against Dan3 – 9Live · You resigned',
      'Draw with a deleted player42 – 30Anytime',
    ]);
  });

  it('opens a game with a press', async () => {
    const { onOpenGame } = show(list({ open: [open('Ben')] }));
    await press(/Ben/);
    expect(onOpenGame).toHaveBeenCalledWith('Ben');
  });

  it('says that there are no games and leads to play', async () => {
    const { onHome } = show(list({}));
    expect(await screen.findByText('No games yet.')).toBeDefined();
    await press('Play');
    expect(onHome).toHaveBeenCalledOnce();
  });

  it('shares the link again of a game that waits for it', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    show(list({ open: [open('abc', { opponent: null, waits: 'link' })] }));
    await press('Copy the link');
    expect(await screen.findByText('Link copied')).toBeDefined();
    expect(writeText).toHaveBeenCalledWith(`${location.origin}/#/game/abc?invite=1&pace=relaxed`);
  });

  it('cancels a game that waits for its link after asking once', async () => {
    let status = 500;
    let games = [open('abc', { pace: 'live', opponent: null, endsAt: null, waits: 'link' })];
    const { calls } = show(() => Response.json({ open: games, finished: [] }), {
      'DELETE /api/games/abc/invite': () => new Response(null, { status }),
    });
    await press('Cancel game');
    await press('Keep it');
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);

    await press('Cancel game');
    await press('Stop game');
    expect((await screen.findByRole('alert')).textContent).toBe('Could not cancel. Try again.');

    status = 204;
    games = [];
    await press('Cancel game');
    await press('Stop game');
    expect(await screen.findByText('No games yet.')).toBeDefined();
  });

  it('offers to try again after a failed load', async () => {
    let fails = true;
    show(() => (fails ? new Response(null, { status: 500 }) : list({ open: [open('Ben')] })()));
    expect((await screen.findByRole('alert')).textContent).toBe('Your games did not load.');
    fails = false;
    await press('Try again');
    expect(await screen.findByRole('button', { name: /Ben/ })).toBeDefined();
  });

  it('loads again when the page comes back and keeps the list when that fails', async () => {
    let answer = list({ open: [open('Ben')] });
    show(() => answer());
    await screen.findByRole('button', { name: /Ben/ });

    answer = list({ open: [open('Cleo')] });
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(await screen.findByRole('button', { name: /Cleo/ })).toBeDefined();

    answer = () => new Response(null, { status: 500 });
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    expect(await screen.findByRole('alert')).toBeDefined();
    expect(screen.getByRole('button', { name: /Cleo/ })).toBeDefined();
  });

  it('sends a signed-out player to the sign-in', async () => {
    fakeServer({ 'GET /api/me': () => new Response(null, { status: 401 }) });
    render(<GamesScreen onHome={vi.fn()} onOpenGame={vi.fn()} />);
    await waitFor(() => expect(window.location.hash).toBe('#/signin?returnTo=%23%2Fgames'));
  });
});
