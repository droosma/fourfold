import { newGame, scoreForest, viewFor } from '@fourfold/engine';
import type { EndReason, PlacedTree, PlayerIndex, PlayerView } from '@fourfold/engine';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePlayer } from '../data/player';
import type { TableGame } from '../table/tableGame';
import { fakeServer, robin } from '../test/fakeServer';
import { fakePush, PUSH_KEY } from '../test/fakePush';
import { ResultSheet } from './ResultSheet';

const bot = { name: 'Bot', bot: true };
const ben = { name: 'Ben', bot: false };

const forest: PlacedTree[] = [
  {
    cardId: 'first',
    kind: 'hornbeam',
    guests: {
      above: { cardId: 'g1', kind: 'mistletoe' },
      below: { cardId: 'g2', kind: 'morel' },
      left: { cardId: 'g3', kind: 'elk' },
      right: { cardId: 'g4', kind: 'hawkmoth' },
    },
  },
  { cardId: 'last', kind: 'alder', guests: { below: { cardId: 'g5', kind: 'newt' } } },
];

function show(winners: PlayerIndex[], opponent = bot, reason: EndReason = 'completed') {
  const score = scoreForest(forest, [[]]);
  const base = viewFor(newGame('result', 0), 0);
  const result = { scores: [score.total, 0], winners, reason };
  const view: PlayerView = { ...base, forest, score, result };
  const game = { view, recent: [], opponent, waiting: false, act: () => null };
  const props = { game, result, onPlayAgain: vi.fn(), onLook: vi.fn(), onHome: vi.fn() };
  render(<ResultSheet {...props} />);
  return { ...props, total: score.total };
}

const player = (name: string) => screen.getByRole('region', { name });
const points = (name: string) =>
  within(player(name))
    .getAllByRole('listitem')
    .map((item) => [item.firstChild!.textContent, Number(item.querySelector('b')!.textContent)]);

describe('ResultSheet', () => {
  it.each<[PlayerIndex[], string]>([
    [[0], 'You win'],
    [[1], 'The bot wins'],
    [[0, 1], 'A draw'],
  ])('has for the winners %j the title "%s"', (winners, title) => {
    show(winners);
    expect(screen.getByRole('dialog', { name: title })).toBeDefined();
  });

  it('calls a person by name in the title and the points', () => {
    show([1], ben);
    expect(screen.getByRole('dialog', { name: 'Ben wins' })).toBeDefined();
    expect(within(player('Ben')).getByRole('heading').textContent).toBe('Ben 0 points');
    expect(document.body.innerHTML).not.toMatch(/\bbot\b/i);
  });

  it.each<[EndReason, PlayerIndex[], string, string | null]>([
    ['completed', [0], 'You win', null],
    ['completed', [1], 'Ben wins', null],
    ['completed', [0, 1], 'A draw', null],
    ['resign', [0], 'You win', 'Ben resigned'],
    ['resign', [1], 'Ben wins', 'You resigned'],
    ['timeout', [0], 'You win', 'Ben did not play in time'],
    ['timeout', [1], 'Ben wins', 'You did not play in time'],
  ])('tells a person after %s with the winners %j: "%s"', (reason, winners, title, sentence) => {
    show(winners, ben, reason);
    const dialog = screen.getByRole('dialog', { name: title });
    const described = dialog.getAttribute('aria-describedby');
    expect(described && document.getElementById(described)!.textContent).toBe(sentence);
  });

  it('splits the points into parts that add up to the total', () => {
    const { total } = show([0]);
    expect(points('You')).toEqual([
      ['Trees', 9],
      ['Animals', 14],
      ['Plants', 4],
      ['Fungi', 1],
    ]);
    expect(total).toBe(28);
    expect(within(player('You')).getByRole('heading').textContent).toBe('You 28 points');
    expect(within(player('Bot')).getByRole('heading').textContent).toBe('Bot 0 points');
  });

  it.each(['Play again', 'Look at the forests', 'Home'] as const)('offers "%s"', (name) => {
    const props = show([0]);
    fireEvent.click(screen.getByRole('button', { name }));
    const called = {
      'Play again': props.onPlayAgain,
      'Look at the forests': props.onLook,
      Home: props.onHome,
    }[name];
    expect(called).toHaveBeenCalledOnce();
  });

  it('closes on Escape', () => {
    const { onLook } = show([0]);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onLook).toHaveBeenCalledOnce();
  });
});

describe('ResultSheet after an online game', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { pace: 'relaxed' as const, outcome: 'offers' },
    { pace: 'live' as const, outcome: 'does not offer' },
  ])('after a $pace game $outcome notifications', async ({ pace }) => {
    fakePush();
    const calls = fakeServer({
      'GET /api/me': () => Response.json(robin),
      'GET /api/push': () => Response.json({ publicKey: PUSH_KEY }),
    });
    const view = viewFor(newGame('result', 0), 0);
    const result = { scores: [0, 0], winners: [0 as const], reason: 'completed' as const };
    const online = { gameId: 'abc', pace, rematch: null };
    const game = {
      view: { ...view, result },
      recent: [],
      opponent: ben,
      waiting: false,
      act: () => null,
      online: online as unknown as NonNullable<TableGame['online']>,
    };
    render(<ResultSheet game={game} result={result} onLook={vi.fn()} onHome={vi.fn()} />);
    const name = 'Turn on notifications';
    if (pace === 'relaxed') {
      expect(await screen.findByRole('button', { name })).toBeDefined();
    } else {
      const player = renderHook(() => usePlayer());
      await waitFor(() => expect(player.result.current.state.status).toBe('signed-in'));
      await act(() => new Promise((resolve) => setTimeout(resolve)));
      expect(calls.map(({ path }) => path)).not.toContain('/api/push');
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });
});
