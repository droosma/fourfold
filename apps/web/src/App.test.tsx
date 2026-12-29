import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('App', () => {
  it.each([
    ['', 'Fourfold'],
    ['#/', 'Fourfold'],
    ['#/game', 'Game'],
    ['#/rules', 'How to play'],
    ['#/nowhere', 'Fourfold'],
  ])('shows for the hash "%s" the screen %s', async (hash, title) => {
    window.location.hash = hash;
    render(<App />);
    expect(await heading(title)).toBeDefined();
  });

  it.each([
    ['Start a game', 'Game', '#/game'],
    ['How to play', 'How to play', '#/rules'],
  ])('goes from "%s" to the page %s and back', async (action, title, hash) => {
    render(<App />);
    press(action);
    expect(await heading(title)).toBeDefined();
    expect(window.location.hash).toBe(hash);
    press('Back');
    expect(await heading('Fourfold')).toBeDefined();
  });
});
