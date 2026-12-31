import { describe, expect, it } from 'vitest';

import { parseLiveSearchMessage } from './index';

describe('parseLiveSearchMessage', () => {
  it.each([
    { type: 'searching', waitedMs: 0 },
    { type: 'nobody' },
    { type: 'matched', gameId: 'g' },
    { type: 'refused', code: 'not-joined' },
  ])('parses $type', (message) => {
    expect(parseLiveSearchMessage(JSON.stringify(message))).toEqual({ ok: true, value: message });
  });

  it.each([
    ['nothing', 'bad-json'],
    ['{"type":"matched"}', 'bad-message'],
    ['{"type":"refused","code":"tired"}', 'bad-message'],
  ])('refuses %s', (raw, error) => {
    expect(parseLiveSearchMessage(raw)).toEqual({ ok: false, error });
  });
});
