import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createRng, randomInt, shuffle } from './index';

const take = (seed: string, count: number) => {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => rng.next());
};

describe('createRng', () => {
  it('gives the same 100 numbers for the same seed', () => {
    expect(take('forest', 100)).toEqual(take('forest', 100));
  });

  it('keeps the first three numbers of the seed forest', () => {
    expect(take('forest', 3)).toEqual([
      0.9097244744189084, 0.11255060648545623, 0.1410880945622921,
    ]);
  });

  it('gives other numbers for another seed', () => {
    expect(take('forest', 100)).not.toEqual(take('meadow', 100));
  });

  it('stays at or above 0 and below 1 for each seed', () => {
    fc.assert(
      fc.property(fc.string(), (seed) => {
        expect(take(seed, 50).every((n) => n >= 0 && n < 1)).toBe(true);
      }),
    );
  });
});

describe('shuffle', () => {
  it('keeps all items and does not change its input', () => {
    fc.assert(
      fc.property(fc.array(fc.integer()), fc.string(), (items, seed) => {
        const before = [...items];
        const result = shuffle(items, createRng(seed));
        expect(items).toEqual(before);
        expect(result).not.toBe(items);
        expect([...result].sort((a, b) => a - b)).toEqual([...before].sort((a, b) => a - b));
      }),
    );
  });

  it('gives the same order for the same seed and another order for another seed', () => {
    const items = Array.from({ length: 82 }, (_, i) => i);
    expect(shuffle(items, createRng('forest'))).toEqual(shuffle(items, createRng('forest')));
    expect(shuffle(items, createRng('forest'))).not.toEqual(shuffle(items, createRng('meadow')));
  });
});

describe('randomInt', () => {
  it('gives each value below 6 between 800 and 1200 times in 6000 draws', () => {
    const rng = createRng('dice');
    const counts = new Map<number, number>();
    for (let i = 0; i < 6000; i++) {
      const value = randomInt(rng, 6);
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    for (const count of counts.values()) {
      expect(count).toBeGreaterThanOrEqual(800);
      expect(count).toBeLessThanOrEqual(1200);
    }
  });
});
