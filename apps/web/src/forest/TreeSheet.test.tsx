import { scoreForest } from '@fourfold/engine';
import type { PlacedTree } from '@fourfold/engine';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GUEST_TEXT, TREE_TEXT } from '../cards/texts';
import { TreeSheet } from './TreeSheet';

const forest: PlacedTree[] = [
  {
    cardId: 'a',
    kind: 'aspen',
    guests: {
      above: { cardId: 'g1', kind: 'siskin' },
      left: { cardId: 'g2', kind: 'newt' },
      right: { cardId: 'g3', kind: 'elk' },
    },
  },
  { cardId: 'b', kind: 'bare', guests: {} },
];

function show(treeId = 'a') {
  const onStep = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <TreeSheet
      forest={forest}
      score={scoreForest(forest, [])}
      treeId={treeId}
      onStep={onStep}
      onClose={onClose}
    />,
  );
  return { onStep, onClose, ...view };
}

const button = (name: string) => screen.getByRole('button', { name });

describe('TreeSheet', () => {
  it('shows each guest on its side with picture, text and points now', () => {
    show();
    for (const [name, kind, points] of [
      ['Siskin above', 'siskin', '1 point'],
      ['Alpine newt on the left', 'newt', '2 points'],
      ['Elk on the right', 'elk', '11 points'],
    ] as const) {
      const place = screen.getByRole('group', { name });
      expect(within(place).getByText(GUEST_TEXT[kind].name)).toBeDefined();
      expect(within(place).getByText(GUEST_TEXT[kind].points)).toBeDefined();
      expect(within(place).getByText(points)).toBeDefined();
      expect(place.querySelector('img')?.getAttribute('src')).toContain(`g-${kind}.webp`);
    }
    expect(screen.getByText('Free place below')).toBeDefined();
  });

  it('shows the points of the tree itself and of all parts together', () => {
    show();
    const dialog = screen.getByRole('dialog', { name: 'Aspen' });
    expect(dialog.textContent).toContain(
      `The tree itself: 3 points. Card text: ${TREE_TEXT.aspen.points}`,
    );
    expect(screen.getByText('17 points with its guests')).toBeDefined();
  });

  it('shows four free places on a bare tree', () => {
    show('b');
    expect(screen.getAllByText(/^Free place/)).toHaveLength(4);
  });

  it.each([
    ['Previous tree', -1],
    ['Next tree', 1],
  ])('asks for a step on %s', (name, delta) => {
    const { onStep } = show();
    fireEvent.click(button(name));
    expect(onStep).toHaveBeenCalledExactlyOnceWith(delta);
  });

  it('closes on a press outside, not on a press inside', () => {
    const { onClose, container } = show();
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(container.querySelector('[data-sign="backdrop"]')!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps the focus inside with Tab', () => {
    show();
    expect(document.activeElement).toBe(button('Close'));
    fireEvent.keyDown(button('Close'), { key: 'Tab' });
    expect(document.activeElement).toBe(button('Previous tree'));
    fireEvent.keyDown(button('Previous tree'), { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(button('Close'));
  });

  it.each([
    ['Tab', false, 'Previous tree'],
    ['Shift+Tab', true, 'Close'],
  ])('keeps the focus inside with %s from the sheet itself', (_, shiftKey, name) => {
    show();
    const dialog = screen.getByRole('dialog');
    dialog.focus();
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey });
    expect(document.activeElement).toBe(button(name));
  });
});
