const SIGN_IN = '#/signin';

export const isSignInHash = (hash: string) => hash === SIGN_IN || hash.startsWith(`${SIGN_IN}?`);

const queryOf = (hash: string) => new URLSearchParams(hash.slice(SIGN_IN.length + 1));

function returnRoute(wanted: string | null): string {
  if (!wanted?.startsWith('#/')) return '#/';
  return isSignInHash(wanted) ? returnRoute(queryOf(wanted).get('returnTo')) : wanted;
}

export function readSignInHash(hash: string): { returnTo: string; failed: boolean } {
  const query = queryOf(hash);
  return { returnTo: returnRoute(query.get('returnTo')), failed: query.get('error') === '1' };
}

export const signInHash = (returnTo: string) =>
  `${SIGN_IN}?returnTo=${encodeURIComponent(returnTo)}`;
