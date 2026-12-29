import { scoreForest } from '@fourfold/engine';
import type { ForestScore, GuestKind, PlacedTree, Side, TreeKind } from '@fourfold/engine';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ForestGrid } from './ForestGrid';
import styles from './TreeTile.module.css';

function tree(
  cardId: string,
  kind: TreeKind,
  guests: Partial<Record<Side, GuestKind>> = {},
): PlacedTree {
  return {
    cardId,
    kind,
    guests: Object.fromEntries(
      Object.entries(guests).map(([side, guest]) => [
        side,
        { cardId: `${cardId}-${side}`, kind: guest },
      ]),
    ),
  };
}

const scoreOf = (forest: readonly PlacedTree[], points: number[]): ForestScore => ({
  total: points.reduce((sum, value) => sum + value, 0),
  trees: forest.map(({ cardId }, i) => ({ cardId, tree: 0, guests: {}, total: points[i] ?? 0 })),
});

function show(
  forest: readonly PlacedTree[],
  props: Partial<ComponentProps<typeof ForestGrid>> = {},
) {
  const onPress = vi.fn();
  const view = render(
    <ForestGrid forest={forest} score={scoreForest(forest, [])} onPress={onPress} {...props} />,
  );
  return { onPress, ...view };
}

const aspen = tree('a', 'aspen', { above: 'siskin', right: 'elk' });

describe('ForestGrid', () => {
  it.each([
    [0, 2],
    [2, 2],
    [3, 3],
    [6, 3],
    [7, 4],
    [10, 4],
    [14, 4],
  ])('shows %i trees in %i columns', (count, columns) => {
    show(Array.from({ length: count }, (_, i) => tree(`t${i}`, 'alder')));
    expect(screen.getByRole('region', { name: 'Forest' }).style.gridTemplateColumns).toBe(
      `repeat(${columns}, minmax(0px, 1fr))`,
    );
    expect(screen.queryAllByRole('button')).toHaveLength(count);
  });

  it('says in a friendly line that there are no trees yet', () => {
    show([]);
    expect(screen.getByText(/No trees yet\. Play a tree first/)).toBeDefined();
  });

  it('names a tree with its points and guests', () => {
    show([aspen], { score: scoreOf([aspen], [13]) });
    expect(
      screen.getByRole('button', { name: 'Aspen, 13 points, siskin above, elk on the right' }),
    ).toBeDefined();
  });

  it('names a tree without guests', () => {
    const forest = [tree('b', 'alder')];
    show(forest, { score: scoreOf(forest, [1]) });
    expect(screen.getByRole('button', { name: 'Alder, 1 point, no guests' })).toBeDefined();
  });

  it('shows the points of the score', () => {
    const forest = [aspen, tree('b', 'alder')];
    show(forest, { score: scoreOf(forest, [41, 37]) });
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['41', '37']);
  });

  it('shows a picture for each guest and a dot for each free side', () => {
    const { container } = show([aspen]);
    const pictures = [...container.querySelectorAll('img')].map((img) => img.getAttribute('src'));
    expect(pictures).toEqual([
      expect.stringContaining('t-aspen.webp'),
      expect.stringContaining('g-siskin.webp'),
      expect.stringContaining('g-elk.webp'),
    ]);
    expect(container.querySelectorAll('[data-sign="dot"]')).toHaveLength(2);
    expect(container.querySelector('[data-sign="plus"]')).toBeNull();
  });

  it('reports a press with the tree', () => {
    const { onPress } = show([aspen]);
    fireEvent.click(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('marks the tree that changed last', () => {
    show([aspen, tree('b', 'alder')], { fresh: 'b' });
    const [first, second] = screen.getAllByRole('button');
    expect(first!.classList.contains(styles.fresh!)).toBe(false);
    expect(second!.classList.contains(styles.fresh!)).toBe(true);
    expect(second!.getAttribute('aria-description')).toBe('changed last');
  });

  describe('while a tree is chosen for a guest', () => {
    const forest = [aspen, tree('b', 'alder'), tree('c', 'yew')];
    const target = { side: 'right', kind: 'bison', open: ['b', 'c'], chosen: null } as const;

    it('dims and disables a closed tree, and a press does nothing', () => {
      const { onPress } = show(forest, { target });
      const closed = screen.getByRole<HTMLButtonElement>('button', { name: /^Aspen/ });
      expect(closed.disabled).toBe(true);
      expect(closed.classList.contains(styles.closed!)).toBe(true);
      fireEvent.click(closed);
      expect(onPress).not.toHaveBeenCalled();
    });

    it('shows a plus on the free side of each open tree', () => {
      const { container, onPress } = show(forest, { target });
      expect(container.querySelectorAll('[data-sign="plus"]')).toHaveLength(2);
      fireEvent.click(screen.getByRole('button', { name: /^Alder/ }));
      expect(onPress).toHaveBeenCalledExactlyOnceWith('b');
    });

    it('shows the guest on the chosen tree', () => {
      const { container } = show(forest, { target: { ...target, chosen: 'c' } });
      const chosen = screen.getByRole('button', { name: /^Yew/ });
      expect(chosen.getAttribute('aria-pressed')).toBe('true');
      expect(chosen.querySelector('img[src*="g-bison"]')).not.toBeNull();
      expect(container.querySelectorAll('[data-sign="plus"]')).toHaveLength(1);
    });
  });
});
