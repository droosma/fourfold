import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { loadGame } from './game/savedGame';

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
    ['Start a game', 'Game', '#/game', 'Home'],
    ['How to play', 'How to play', '#/rules', 'Back'],
  ])('goes from "%s" to the page %s and back', async (action, title, hash, back) => {
    render(<App />);
    press(action);
    expect(await heading(title)).toBeDefined();
    expect(window.location.hash).toBe(hash);
    press(back);
    expect(await heading('Fourfold')).toBeDefined();
  });

  it('continues the same game after a visit of the home screen', async () => {
    render(<App />);
    press('Start a game');
    await heading('Game');
    const saved = loadGame();
    press('Home');
    await heading('Fourfold');
    press('Continue');
    await heading('Game');
    expect(loadGame()).toEqual(saved);
  });
});
