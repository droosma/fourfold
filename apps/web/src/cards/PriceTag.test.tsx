import { createDeck, colorsOf } from '@fourfold/engine';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PriceTag } from './PriceTag';

const colors = [...new Set(createDeck().cards.flatMap(colorsOf))];

describe('PriceTag', () => {
  it('gives the six colors six different signs', () => {
    const { container } = render(
      colors.map((color) => <PriceTag key={color} price={1} color={color} />),
    );
    const shapes = [...container.querySelectorAll('svg')].map((svg) => svg.innerHTML);
    expect(new Set(shapes).size).toBe(6);
  });

  it('names the price and the color', () => {
    render(<PriceTag price={2} color="rowan" />);
    expect(screen.getByRole('img', { name: 'price 2, color rowan' }).textContent).toBe('2');
  });

  it('has no sign without a color', () => {
    const { container } = render(<PriceTag price={0} />);
    expect(screen.getByRole('img', { name: 'price 0' })).toBeDefined();
    expect(container.querySelector('svg')).toBeNull();
  });
});
