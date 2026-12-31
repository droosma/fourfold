import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePace } from './pace';

afterEach(() => vi.unstubAllGlobals());

describe('usePace', () => {
  it('keeps the choice in a browser that refuses to store it', () => {
    const refuse = () => {
      throw new Error('refused');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
    const first = renderHook(() => usePace());
    expect(first.result.current[0]).toBe('live');

    act(() => first.result.current[1]('relaxed'));

    expect(first.result.current[0]).toBe('relaxed');
    expect(renderHook(() => usePace()).result.current[0]).toBe('relaxed');
  });
});
