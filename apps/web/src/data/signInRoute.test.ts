import { describe, expect, it } from 'vitest';
import { isSignInHash, readSignInHash, signInHash } from './signInRoute';

describe('the sign-in address', () => {
  it('carries the route to come back to', () => {
    expect(readSignInHash(signInHash('#/game'))).toEqual({ returnTo: '#/game', failed: false });
  });

  it('says that the last attempt failed', () => {
    expect(readSignInHash('#/signin?error=1')).toEqual({ returnTo: '#/', failed: true });
  });

  it('takes the route out of a sign-in address that a failed attempt returns', () => {
    const failed = `#/signin?error=1&returnTo=${encodeURIComponent(signInHash('#/rules'))}`;
    expect(readSignInHash(failed)).toEqual({ returnTo: '#/rules', failed: true });
  });

  it.each(['https://example.com', '//example.com', 'game', ''])('goes Home for "%s"', (wanted) => {
    expect(readSignInHash(signInHash(wanted)).returnTo).toBe('#/');
  });

  it.each([
    ['#/signin', true],
    ['#/signin?error=1', true],
    ['#/signing', false],
  ])('knows whether %s is the sign-in', (hash, expected) => {
    expect(isSignInHash(hash)).toBe(expected);
  });
});
