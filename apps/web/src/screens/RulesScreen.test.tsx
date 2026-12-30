import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GUEST_TEXT, TREE_TEXT } from '../cards/texts';
import { RulesScreen } from './RulesScreen';

const species = [
  ...Object.entries(TREE_TEXT)
    .filter(([kind]) => kind !== 'bare')
    .map(([, text]) => text),
  ...Object.values(GUEST_TEXT),
];

describe('RulesScreen', () => {
  it('shows all 22 species with their texts', () => {
    render(<RulesScreen onBack={vi.fn()} />);
    const shown = screen
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.closest('li')!);
    expect(shown).toHaveLength(22);
    for (const [i, { name, points }] of species.entries()) {
      expect(within(shown[i]!).getByRole('heading').textContent).toBe(name);
      expect(within(shown[i]!).getByText(points)).toBeDefined();
    }
  });

  it('does not offer to skip an effect or a bonus', () => {
    const { container } = render(<RulesScreen onBack={vi.fn()} />);
    expect(container.textContent).not.toContain('skip');
  });

  it('goes back', () => {
    const onBack = vi.fn();
    render(<RulesScreen onBack={onBack} />);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledOnce();
  });
});
