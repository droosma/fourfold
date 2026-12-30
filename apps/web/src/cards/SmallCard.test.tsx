import { GUESTS, TREES } from '@fourfold/engine';
import type { GuestKind, TreeKind } from '@fourfold/engine';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SmallCard } from './SmallCard';
import type { SmallCardState } from './SmallCard';
import styles from './SmallCard.module.css';
import { cardById, cardWith } from './testCards';

const kinds = [...Object.keys(TREES), ...Object.keys(GUESTS)] as (TreeKind | GuestKind)[];

function show(id: string, state: SmallCardState = 'plain') {
  const onPress = vi.fn();
  const view = render(<SmallCard card={cardById(id)} state={state} onPress={onPress} />);
  return { onPress, button: screen.getByRole('button'), ...view };
}

describe('SmallCard', () => {
  it.each(kinds)('draws the species %s', (kind) => {
    const { container } = render(
      <SmallCard card={cardWith(kind)} state="plain" onPress={vi.fn()} />,
    );
    const pictures = [...container.querySelectorAll('img')].map((img) => img.getAttribute('src'));
    expect(pictures.some((src) => src?.includes(`-${kind}.webp`))).toBe(true);
  });

  it.each([
    ['guests-raven-morel', 'Raven above or morel below, prices 2, 2'],
    ['guests-elk-bison', 'Elk on the left or bison on the right, prices 3, 2'],
    ['tree-pine-1', 'Scots pine, price 1'],
  ])('names the card %s', (id, name) => {
    show(id);
    expect(screen.getByRole('button', { name })).toBeDefined();
  });

  it('shows both halves of a guest card, each with a price', () => {
    const { container } = show('guests-raven-morel');
    expect(container.querySelectorAll('img')).toHaveLength(2);
    expect(container.querySelectorAll('svg[data-sign]')).toHaveLength(2);
  });

  it.each([
    ['tree-pine-1', 'tree'],
    ['guests-raven-morel', 'upright'],
    ['guests-elk-bison', 'sideways'],
  ] as const)('lays out the card %s as %s', (id, layout) => {
    const { button } = show(id);
    const applied = (['tree', 'upright', 'sideways'] as const).filter((name) =>
      button.classList.contains(styles[name]!),
    );
    expect(applied).toEqual([layout]);
  });

  it.each([
    ['match', 'Scots pine, price 1, match'],
    ['new', 'Scots pine, price 1, new'],
  ] as const)('has the visible word of the state %s in its name', (state, name) => {
    show('tree-pine-1', state);
    expect(screen.getByRole('button', { name })).toBeDefined();
  });

  it('reports a press', () => {
    const { button, onPress } = show('tree-yew-1');
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it.each([
    ['plain', '', false, 'false', 'color yew'],
    ['selected', '', true, 'true', 'color yew, selected'],
    ['paying', '✓', false, 'true', 'color yew, used to pay'],
    ['match', ' Match', false, 'false', 'color yew'],
    ['new', ' New', false, 'false', 'color yew'],
  ] as const)('marks the state %s besides color', (state, mark, framed, pressed, description) => {
    const { button, container } = show('tree-yew-1', state);
    expect(button.textContent).toBe(`2${mark}`);
    expect(container.querySelector('[data-sign="frame"]') !== null).toBe(framed);
    expect(button.getAttribute('aria-pressed')).toBe(pressed);
    expect(button.getAttribute('aria-description')).toBe(description);
  });
});
