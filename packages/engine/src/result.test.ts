import { describe, expect, it } from 'vitest';
import { err, ok } from './index';

describe('result', () => {
  it('wraps a value and an error', () => {
    expect(ok(1)).toEqual({ ok: true, value: 1 });
    expect(err('no')).toEqual({ ok: false, error: 'no' });
  });
});
