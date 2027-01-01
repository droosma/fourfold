import { z } from 'zod';

import { appOrigin } from './auth.js';
import { base64url, hostCookie, randomValue, readCookie } from './cookies.js';
import type { Env } from './env.js';
import { findOrCreatePlayer } from './players.js';
import { createSession } from './sessions.js';

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'] as const;
const COOKIE = '__Host-oauth';

const Attempt = z.object({
  state: z.string(),
  nonce: z.string(),
  verifier: z.string(),
  returnTo: z.string(),
});

const TokenResponse = z.object({ id_token: z.string() });

const Claims = z.object({
  iss: z.enum(ISSUERS),
  aud: z.string(),
  exp: z.number(),
  nonce: z.string(),
  sub: z.string().min(1),
  given_name: z.string().optional(),
});

const hashRoute = (value: string | null) => (value?.startsWith('#/') ? value : '#/');

class Refusal extends Error {}

export const googleSetUp = (env: Env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

const redirectUri = (request: Request, env: Env) =>
  new URL('/api/auth/google/callback', appOrigin(request, env)).toString();

function redirect(location: string, ...cookies: string[]): Response {
  const headers = new Headers({ Location: location });
  for (const cookie of cookies) {
    headers.append('Set-Cookie', cookie);
  }
  return new Response(null, { status: 302, headers });
}

export async function startGoogle(request: Request, env: Env): Promise<Response> {
  const wanted = new URL(request.url).searchParams.get('returnTo');
  if (!googleSetUp(env)) {
    console.warn('Google sign-in failed: no Google credentials');
    return redirect(new URL(failedLocation(hashRoute(wanted)), appOrigin(request, env)).href);
  }
  const attempt: z.infer<typeof Attempt> = {
    state: randomValue(),
    nonce: randomValue(),
    verifier: randomValue(),
    returnTo: hashRoute(wanted),
  };
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(attempt.verifier));
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(request, env),
    response_type: 'code',
    scope: 'openid profile',
    prompt: 'select_account',
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge: base64url(new Uint8Array(digest)),
    code_challenge_method: 'S256',
  }).toString();
  const value = encodeURIComponent(JSON.stringify(attempt));
  return redirect(url.toString(), hostCookie(COOKIE, value, 10 * 60));
}

function readAttempt(request: Request): z.infer<typeof Attempt> {
  const value = readCookie(request, COOKIE);
  if (value === null) {
    throw new Refusal('no sign-in cookie');
  }
  return Attempt.parse(JSON.parse(decodeURIComponent(value)));
}

function returnToOfAttempt(request: Request): string {
  try {
    return hashRoute(readAttempt(request).returnTo);
  } catch {
    return '#/';
  }
}

function failedLocation(returnTo: string): string {
  const query = new URLSearchParams({ error: '1' });
  if (returnTo !== '#/') {
    query.set('returnTo', returnTo);
  }
  return `/#/signin?${query.toString()}`;
}

function readClaims(idToken: string): z.infer<typeof Claims> {
  const payload = (idToken.split('.')[1] ?? '').replaceAll('-', '+').replaceAll('_', '/');
  const bytes = Uint8Array.from(atob(payload), (char) => char.charCodeAt(0));
  const claims = Claims.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
  if (!claims.success) {
    const names = claims.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Refusal(`bad ID token claims: ${names}`);
  }
  return claims.data;
}

async function signIn(request: Request, env: Env, fetchToken: typeof fetch) {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Refusal('no Google credentials');
  }
  const query = new URL(request.url).searchParams;
  const attempt = readAttempt(request);
  if (query.get('state') !== attempt.state) {
    throw new Refusal('wrong state');
  }
  const code = query.get('code');
  if (query.has('error') || !code) {
    throw new Refusal('Google returned no code');
  }
  const response = await fetchToken(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: attempt.verifier,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri(request, env),
    }),
  });
  if (!response.ok) {
    throw new Refusal(`the token endpoint answered ${response.status}`);
  }
  const claims = readClaims(TokenResponse.parse(await response.json()).id_token);
  const now = Date.now();
  if (claims.aud !== clientId) {
    throw new Refusal('wrong aud');
  }
  if (claims.exp * 1000 <= now) {
    throw new Refusal('expired ID token');
  }
  if (claims.nonce !== attempt.nonce) {
    throw new Refusal('wrong nonce');
  }
  const player = await findOrCreatePlayer(
    env.DB,
    { provider: 'google', subject: claims.sub },
    claims.given_name ?? '',
  );
  const { setCookie } = await createSession(env.DB, player.id, now);
  return { setCookie, returnTo: attempt.returnTo };
}

export async function finishGoogle(
  request: Request,
  env: Env,
  fetchToken: typeof fetch = fetch,
): Promise<Response> {
  const clearAttempt = hostCookie(COOKIE, '', 0);
  try {
    const { setCookie, returnTo } = await signIn(request, env, fetchToken);
    const { hash } = new URL(returnTo, request.url);
    return redirect(new URL(`/${hash}`, appOrigin(request, env)).href, setCookie, clearAttempt);
  } catch (error) {
    const reason = error instanceof Refusal ? error.message : `unexpected ${(error as Error).name}`;
    console.warn(`Google sign-in failed: ${reason}`);
    return redirect(
      new URL(failedLocation(returnToOfAttempt(request)), appOrigin(request, env)).href,
      clearAttempt,
    );
  }
}
