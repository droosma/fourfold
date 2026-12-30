import { afterEach, describe, expect, it, vi } from 'vitest';
import { newSeed } from './newSeed';

describe('newSeed', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it.each([
    ['takes the seed of the address in development', true, '?seed=fixed', 'fixed'],
    ['takes the time without a seed', true, '', '1000'],
    ['ignores the seed of the address in a build', false, '?seed=fixed', '1000'],
  ])('%s', (_, dev, search, expected) => {
    vi.useFakeTimers({ now: 1000 });
    vi.stubEnv('DEV', dev);
    window.history.replaceState(null, '', `/${search}`);
    expect(newSeed()).toBe(expected);
  });
});
