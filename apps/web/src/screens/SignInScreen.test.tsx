import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeServer, robin } from '../test/fakeServer';
import { SignInScreen } from './SignInScreen';

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const signedOut = () => new Response(null, { status: 401 });
const button = (name: string) => screen.findByRole('button', { name });

function show({ returnTo = '#/rules', failed = false } = {}) {
  const onHome = vi.fn();
  render(<SignInScreen returnTo={returnTo} failed={failed} onHome={onHome} />);
  return onHome;
}

describe('SignInScreen', () => {
  it('leads to Google with the route to come back to', async () => {
    fakeServer({ 'GET /api/me': signedOut });
    show();
    const link = await screen.findByRole('link', { name: 'Continue with Google' });
    const url = new URL(link.getAttribute('href')!, 'http://localhost');
    expect(url.pathname).toBe('/api/auth/google/start');
    expect(url.searchParams.get('returnTo')).toBe('#/signin?returnTo=%23%2Frules');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('links to the privacy page', () => {
    fakeServer({ 'GET /api/me': signedOut });
    show();
    expect(screen.getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe('/privacy');
  });

  it('says that the sign-in did not work', async () => {
    fakeServer({ 'GET /api/me': signedOut });
    show({ failed: true });
    expect((await screen.findByRole('alert')).textContent).toContain('Sign-in did not work');
  });

  it('signs in a test player and goes back', async () => {
    fakeServer({
      'GET /api/auth/config': () => Response.json({ dev: true }),
      'GET /api/me': (call) => (call.search === '?dev=Ana' ? Response.json(robin) : signedOut()),
    });
    show();
    fireEvent.click(await button('Play as Ana'));
    await waitFor(() => expect(window.location.hash).toBe('#/rules'));
  });

  it('offers no test players when the server allows none', async () => {
    fakeServer({
      'GET /api/auth/config': () => Response.json({ dev: false }),
      'GET /api/me': signedOut,
    });
    show();
    await screen.findByRole('link', { name: 'Continue with Google' });
    expect(screen.queryByRole('button', { name: /^Play as/ })).toBeNull();
  });

  it('asks a new player to confirm the name first', async () => {
    const calls = fakeServer({
      'GET /api/me': () => Response.json({ ...robin, nameChosen: false }),
      'PATCH /api/me': () => Response.json({ ...robin, name: 'Sam' }),
    });
    show();
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Display name' });
    expect(input.value).toBe('Robin');
    expect(window.location.hash).toBe('');
    fireEvent.change(input, { target: { value: ' Sam ' } });
    fireEvent.click(await button('Continue'));
    await waitFor(() => expect(window.location.hash).toBe('#/rules'));
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ name: 'Sam' });
  });

  it('offers the test players after the server comes back', async () => {
    let away = true;
    const gone = () => new Response(null, { status: 502 });
    fakeServer({
      'GET /api/auth/config': () => (away ? gone() : Response.json({ dev: true })),
      'GET /api/me': () => (away ? gone() : signedOut()),
    });
    show();
    const retry = await button('Try again');
    away = false;
    fireEvent.click(retry);
    expect(await button('Play as Ana')).toBeDefined();
    expect(await button('Play as Ben')).toBeDefined();
  });

  it('leads Home from the name sheet', async () => {
    fakeServer({ 'GET /api/me': () => Response.json({ ...robin, nameChosen: false }) });
    const onHome = show();
    fireEvent.click(await button('Cancel'));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Display name' }), { key: 'Escape' });
    expect(onHome).toHaveBeenCalledTimes(2);
  });

  it('offers to try again while the server is away', async () => {
    let away = true;
    fakeServer({
      'GET /api/me': () => (away ? new Response(null, { status: 502 }) : signedOut()),
    });
    const onHome = show();
    const retry = await button('Try again');
    fireEvent.click(await button('Home'));
    expect(onHome).toHaveBeenCalledOnce();
    away = false;
    fireEvent.click(retry);
    expect(await screen.findByRole('link', { name: 'Continue with Google' })).toBeDefined();
  });
});
