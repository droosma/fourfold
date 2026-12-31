import { describe, expect, it } from 'vitest';

import { type LiveEntry, choose, nextChange } from '../src/livePairs.js';

const NOW = 1_900_000_000_000;

const entry = (playerId: string, waited = 0, more: Partial<LiveEntry> = {}): LiveEntry => ({
  playerId,
  askedAt: NOW - waited,
  struck: false,
  lastStranger: null,
  blocked: [],
  ...more,
});

const struck = { struck: true };

describe('choose', () => {
  it.each<[string, LiveEntry[], string | null]>([
    ['nobody waits', [], null],
    ['one waits', [entry('ana', 1000)], null],
    ['the longer waiting is first', [entry('bo', 1000), entry('ana', 2000)], 'ana+bo'],
    [
      'the two who wait longest go first',
      [entry('cas', 1000), entry('ana', 3000), entry('bo', 2000)],
      'ana+bo',
    ],
    ['never themselves', [entry('ana', 1000), entry('ana')], null],
    ['not who they blocked', [entry('ana', 1000, { blocked: ['bo'] }), entry('bo')], null],
    ['not who blocked them', [entry('ana', 1000), entry('bo', 0, { blocked: ['ana'] })], null],
    [
      'somebody else when the longest waiting fits nobody',
      [entry('ana', 3000, { blocked: ['bo', 'cas'] }), entry('bo', 2000), entry('cas')],
      'bo+cas',
    ],
    [
      'the last stranger when nobody else waits',
      [entry('ana', 3000, { lastStranger: 'bo' }), entry('bo', 2000)],
      'ana+bo',
    ],
    [
      'somebody else than the last stranger',
      [entry('ana', 3000, { lastStranger: 'bo' }), entry('bo', 2000), entry('cas')],
      'ana+cas',
    ],
    [
      'somebody else than who had them as last stranger',
      [entry('ana', 3000), entry('bo', 2000, { lastStranger: 'ana' }), entry('cas')],
      'ana+cas',
    ],
    [
      'strikes with strikes first',
      [entry('ana', 9000, struck), entry('bo', 8000), entry('cas', 0, struck)],
      'ana+cas',
    ],
    [
      'no strikes with no strikes first after 20 seconds',
      [entry('ana', 30_000), entry('bo', 25_000, struck), entry('cas')],
      'ana+cas',
    ],
    ['strikes apart before 20 seconds', [entry('ana', 19_999, struck), entry('bo')], null],
    ['strikes open after 20 seconds', [entry('ana', 20_000, struck), entry('bo')], 'ana+bo'],
    [
      'the wait of the one with strikes counts',
      [entry('ana', 30_000), entry('bo', 0, struck)],
      null,
    ],
  ])('%s', (_case, waiting, pair) => {
    const chosen = choose(waiting, NOW);

    expect(chosen && chosen.map((each) => each.playerId).join('+')).toBe(pair);
  });
});

describe('nextChange', () => {
  it.each<[string, number, boolean, number | null]>([
    ['the opening of strikes', 0, true, 20_000],
    ['the word nobody after that', 20_000, true, 40_000],
    ['the word nobody', 5000, false, 55_000],
    ['nothing after 60 seconds', 60_000, false, null],
  ])('is %s', (_case, waited, isStruck, after) => {
    const next = nextChange(entry('ana', waited, { struck: isStruck }), NOW);

    expect(next).toBe(after === null ? null : NOW + after);
  });
});
