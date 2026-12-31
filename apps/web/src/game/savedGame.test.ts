import { newGame } from '@fourfold/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearGame, loadGame, saveGame } from './savedGame';
import type { SavedGame } from './savedGame';

const KEY = 'fourfold.game';
const game: SavedGame = { version: 1, level: 'hard', state: newGame('forest', 1) };

afterEach(() => {
  vi.restoreAllMocks();
});

describe('saved game', () => {
  it('gives back the saved game', () => {
    saveGame(game);
    expect(loadGame()).toEqual(game);
  });

  it('reads a saved result without a reason as completed', () => {
    const result = { scores: [7, 0], winners: [0] };
    const old = { ...game, state: { ...game.state, result } };
    window.localStorage.setItem(KEY, JSON.stringify(old));
    expect(loadGame()?.state.result).toEqual({ ...result, reason: 'completed' });
  });

  it('gives null when nothing is saved', () => {
    expect(loadGame()).toBeNull();
  });

  it('gives null after the game is cleared', () => {
    saveGame(game);
    clearGame();
    expect(loadGame()).toBeNull();
  });

  it.each([
    ['broken JSON', '{"version":1,'],
    ['another version', JSON.stringify({ ...game, version: 2 })],
    ['an unknown level', JSON.stringify({ ...game, level: 'expert' })],
    ['no state', JSON.stringify({ version: 1, level: 'hard' })],
    ['a state without players', JSON.stringify({ ...game, state: { seed: 'forest' } })],
    ['a value that is no object', '7'],
  ])('gives null for %s', (_, stored) => {
    window.localStorage.setItem(KEY, stored);
    expect(loadGame()).toBeNull();
  });

  it('does not throw when the storage is blocked', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
    expect(() => saveGame(game)).not.toThrow();
    expect(() => clearGame()).not.toThrow();
    expect(loadGame()).toBeNull();
  });
});
