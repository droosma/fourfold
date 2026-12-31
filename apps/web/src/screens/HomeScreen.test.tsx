import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { HomeScreen } from './HomeScreen';

function show(saved = false) {
  const props = {
    saved,
    onStart: vi.fn(),
    onContinue: vi.fn(),
    onRules: vi.fn(),
    onProfile: vi.fn(),
  };
  const view = render(<HomeScreen {...props} />);
  return { ...props, ...view };
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const pressed = (name: string) => button(name).getAttribute('aria-pressed');

describe('HomeScreen', () => {
  it('starts a game at normal when nothing is chosen', () => {
    const { onStart } = show();
    press('Start a game');
    expect(pressed('Normal')).toBe('true');
    expect(onStart).toHaveBeenCalledWith('normal');
  });

  it.each(['Easy', 'Normal', 'Hard'])('starts a game at the chosen level %s', (name) => {
    const { onStart } = show();
    press(name);
    press('Start a game');
    expect(onStart).toHaveBeenCalledWith(name.toLowerCase());
  });

  it('remembers the last choice', () => {
    const first = show();
    press('Hard');
    first.unmount();
    show();
    expect(pressed('Hard')).toBe('true');
    expect(pressed('Normal')).toBe('false');
  });

  it('chooses normal when the remembered level is unknown', () => {
    window.localStorage.setItem('fourfold.level', 'expert');
    show();
    expect(pressed('Normal')).toBe('true');
  });

  it('works at normal when the storage throws', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    onTestFinished(() => void vi.restoreAllMocks());

    const { onStart } = show();
    expect(pressed('Normal')).toBe('true');
    press('Hard');
    expect(pressed('Hard')).toBe('true');
    press('Start a game');
    expect(onStart).toHaveBeenCalledWith('hard');
    expect(read).toHaveBeenCalled();
    expect(write).toHaveBeenCalled();
  });

  it('offers no Continue without a saved game', () => {
    show();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
  });

  it('continues a saved game', () => {
    const { onContinue } = show(true);
    press('Continue');
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it('opens the rules', () => {
    const { onRules } = show();
    press('How to play');
    expect(onRules).toHaveBeenCalledOnce();
  });

  it('opens the profile', () => {
    const { onProfile } = show();
    press('Profile');
    expect(onProfile).toHaveBeenCalledOnce();
  });
});
