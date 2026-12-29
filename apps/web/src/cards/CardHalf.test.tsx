import { GUESTS, TREES } from '@fourfold/engine';
import type { GuestKind, TreeKind } from '@fourfold/engine';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CardHalf } from './CardHalf';
import styles from './CardHalf.module.css';
import { cardById, cardWith } from './testCards';
import { GUEST_TEXT, TREE_TEXT } from './texts';

const texts = { ...TREE_TEXT, ...GUEST_TEXT };
const kinds = [...Object.keys(TREES), ...Object.keys(GUESTS)] as (TreeKind | GuestKind)[];

function halfOf(kind: TreeKind | GuestKind) {
  const card = cardWith(kind);
  if (card.type === 'tree') return { card, half: null };
  return { card, half: card.halves[0].kind === kind ? 0 : 1 } as const;
}

describe('CardHalf', () => {
  it.each(kinds)('draws the species %s with its name and points', (kind) => {
    const { container } = render(<CardHalf {...halfOf(kind)} selected={false} dimmed={false} />);
    expect(screen.getByText(texts[kind].name)).toBeDefined();
    expect(screen.getByText(texts[kind].points)).toBeDefined();
    expect(container.querySelector('img')?.getAttribute('src')).toContain(`-${kind}.webp`);
  });

  it('shows the price, the side, the effect and the match bonus', () => {
    render(
      <CardHalf card={cardById('guests-weasel-ivy')} half={0} selected={false} dimmed={false} />,
    );
    expect(screen.getByRole('img', { name: /^price 1, color / })).toBeDefined();
    expect(screen.getByText('on the left')).toBeDefined();
    expect(screen.getByText('Get 1 card')).toBeDefined();
    expect(screen.getByText('Match: another turn')).toBeDefined();
  });

  it('shows a guest card without a half as a bare tree', () => {
    render(
      <CardHalf
        card={cardById('guests-raven-morel')}
        half={null}
        selected={false}
        dimmed={false}
      />,
    );
    expect(screen.getByText('Bare tree')).toBeDefined();
    expect(screen.getByRole('img', { name: 'price 0' })).toBeDefined();
  });

  it('is not a button without onPress', () => {
    render(<CardHalf {...halfOf('elk')} selected={false} dimmed={false} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    [true, true],
    [false, false],
  ])('dims the card when dimmed=%s', (dimmed, marked) => {
    const { container } = render(<CardHalf {...halfOf('elk')} selected={false} dimmed={dimmed} />);
    expect(container.firstElementChild?.classList.contains(styles.dimmed!)).toBe(marked);
  });

  it.each([
    [true, 'true', '✓'],
    [false, 'false', null],
  ])('reports a press and marks selected=%s', (selected, pressed, mark) => {
    const onPress = vi.fn();
    render(<CardHalf {...halfOf('elk')} selected={selected} dimmed={false} onPress={onPress} />);
    const button = screen.getByRole('button');
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledOnce();
    expect(button.getAttribute('aria-pressed')).toBe(pressed);
    const check = screen.queryByText('✓');
    expect(check?.textContent ?? null).toBe(mark);
    expect(check?.getAttribute('aria-hidden') ?? null).toBe(selected ? 'true' : null);
  });
});
