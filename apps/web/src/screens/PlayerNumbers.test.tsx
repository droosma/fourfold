import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeServer, noStats } from '../test/fakeServer';
import { PlayerNumbers } from './PlayerNumbers';

afterEach(() => vi.unstubAllGlobals());

function show(answer: () => Response) {
  fakeServer({ 'GET /api/me/stats': answer });
  render(<PlayerNumbers />);
}

async function numbers() {
  await screen.findByRole('heading', { name: 'Games against people' });
  const values = screen.getAllByRole('definition');
  return screen
    .getAllByRole('term')
    .map((term, index) => `${term.textContent}: ${values[index]?.textContent}`);
}

describe('PlayerNumbers', () => {
  it('shows the numbers with the words for one', async () => {
    show(() =>
      Response.json({
        ...noStats,
        games: 1,
        won: 1,
        winRate: 1,
        averageScore: 1,
        bestScore: 1,
        streak: { outcome: 'won', length: 1 },
      }),
    );
    expect(await numbers()).toEqual([
      'Played: 1 game',
      'Won: 1',
      'Lost: 0',
      'Drawn: 0',
      'Win rate: 100%',
      'Average score: 1 point',
      'Best score: 1 point',
      'Current streak: 1 win in a row',
    ]);
  });

  it('shows the numbers with the words for many, rounded', async () => {
    show(() =>
      Response.json({
        ...noStats,
        games: 6,
        won: 2,
        lost: 3,
        drawn: 1,
        winRate: 2 / 6,
        averageScore: 250 / 6,
        bestScore: 58,
        streak: { outcome: 'lost', length: 2 },
      }),
    );
    expect(await numbers()).toEqual([
      'Played: 6 games',
      'Won: 2',
      'Lost: 3',
      'Drawn: 1',
      'Win rate: 33%',
      'Average score: 41.7 points',
      'Best score: 58 points',
      'Current streak: 2 losses in a row',
    ]);
  });

  it.each([
    ['won', 3, '3 wins in a row'],
    ['lost', 1, '1 loss in a row'],
  ])('names a streak of games %s', async (outcome, length, text) => {
    show(() => Response.json({ ...noStats, games: 3, streak: { outcome, length } }));
    expect(await numbers()).toContain(`Current streak: ${text}`);
  });

  it('has no streak after a draw', async () => {
    show(() => Response.json({ ...noStats, games: 1, drawn: 1 }));
    expect(await numbers()).toContain('Current streak: None');
  });

  it('gives one line, not zeros, without a game', async () => {
    show(() => Response.json(noStats));
    expect(
      await screen.findByText('Finish a game against a person and your numbers show here.'),
    ).toBeDefined();
    expect(screen.queryByRole('term')).toBeNull();
  });

  it('says that the numbers load while there is no reply', () => {
    fakeServer({ 'GET /api/me/stats': () => new Promise<Response>(() => {}) });
    render(<PlayerNumbers />);
    expect(screen.getByRole('status').textContent).toBe('Loading your numbers…');
  });

  it.each([
    ['an error', () => new Response(null, { status: 500 })],
    ['a reply that it cannot read', () => Response.json({ games: 'many' })],
  ])('says that the numbers did not load after %s', async (_, answer) => {
    show(answer);
    expect((await screen.findByRole('alert')).textContent).toBe('Your numbers did not load.');
  });
});
