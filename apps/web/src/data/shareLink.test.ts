import { afterEach, describe, expect, it, vi } from 'vitest';
import { shareLink } from './shareLink';

const writeText = vi.fn(() => Promise.resolve());
const abort = () => Promise.reject(new DOMException('closed', 'AbortError'));
const broken = () => Promise.reject(new DOMException('no', 'NotAllowedError'));

afterEach(() => {
  writeText.mockClear();
  vi.unstubAllGlobals();
});

describe('shareLink', () => {
  it.each([
    ['shared', () => Promise.resolve(), 0],
    ['closed', abort, 0],
    ['copied', broken, 1],
    ['copied', undefined, 1],
  ])('answers %s', async (outcome, share, copies) => {
    vi.stubGlobal('navigator', { share, clipboard: { writeText } });
    expect(await shareLink('https://x.test/#/game/a', 'Play')).toBe(outcome);
    expect(writeText).toHaveBeenCalledTimes(copies);
  });

  it('answers failed when nothing can copy', async () => {
    vi.stubGlobal('navigator', {});
    expect(await shareLink('https://x.test', 'Play')).toBe('failed');
  });
});
