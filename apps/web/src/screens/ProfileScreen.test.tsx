import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeServer, noStats, robin } from '../test/fakeServer';
import { fakePush, PUSH_KEY } from '../test/fakePush';
import { ProfileScreen } from './ProfileScreen';

afterEach(() => vi.unstubAllGlobals());

const me = () => Response.json(robin);
const stats = () => Response.json(noStats);
const done = () => new Response(null, { status: 204 });
const noBlocks = () => Response.json({ blocks: [] });
const broken = () => new Response(null, { status: 500 });
const button = (name: string) => screen.findByRole<HTMLButtonElement>('button', { name });
const press = async (name: string) => fireEvent.click(await button(name));
const alert = async () => (await screen.findByRole('alert')).textContent;
const rename = async (name: string) => {
  await press('Change name');
  fireEvent.change(screen.getByRole('textbox', { name: 'Display name' }), {
    target: { value: name },
  });
  await press('Continue');
};

function show(routes: Parameters<typeof fakeServer>[0]) {
  const calls = fakeServer({
    'GET /api/me': me,
    'GET /api/me/stats': stats,
    'GET /api/me/blocks': noBlocks,
    ...routes,
  });
  const onHome = vi.fn();
  render(<ProfileScreen onHome={onHome} />);
  return { calls, onHome };
}

const deletes = (calls: ReturnType<typeof fakeServer>) =>
  calls.filter((call) => call.method === 'DELETE');

describe('ProfileScreen', () => {
  it('shows the new name after a rename', async () => {
    show({ 'PATCH /api/me': () => Response.json({ ...robin, name: 'Sam' }) });
    await rename('Sam');
    expect(await screen.findByText('Sam')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the old name and says so when a rename fails', async () => {
    show({ 'PATCH /api/me': broken });
    await rename('Sam');
    expect(await alert()).toContain('not saved');
    await press('Cancel');
    expect(screen.getByText('Robin')).toBeDefined();
  });

  it('shows the numbers of the signed-in player', async () => {
    show({ 'GET /api/me/stats': () => Response.json({ ...noStats, games: 2 }) });
    expect(await screen.findByText('2 games')).toBeDefined();
  });

  it('offers notifications', async () => {
    fakePush();
    show({ 'GET /api/push': () => Response.json({ publicKey: PUSH_KEY }) });
    expect(await button('Turn on notifications')).toBeDefined();
  });

  it('keeps the switch for online friends after a reload', async () => {
    let player = robin;
    const routes: Parameters<typeof fakeServer>[0] = {
      'GET /api/me': () => Response.json(player),
      'PATCH /api/me': ({ body }) => {
        player = { ...player, ...(body as { showOnline: boolean }) };
        return Response.json(player);
      },
    };
    const toggle = () =>
      screen.findByRole<HTMLInputElement>('switch', { name: 'Show friends when I am online' });
    const { calls } = show(routes);
    expect((await toggle()).checked).toBe(true);
    fireEvent.click(await toggle());
    await waitFor(async () => expect((await toggle()).checked).toBe(false));
    expect(calls.at(-1)).toMatchObject({ method: 'PATCH', body: { showOnline: false } });

    cleanup();
    show(routes);
    expect((await toggle()).checked).toBe(false);
  });

  it('shows the new position of the switch while it is saved', async () => {
    let answer: (response: Response) => void = () => {};
    show({ 'PATCH /api/me': () => new Promise<Response>((resolve) => (answer = resolve)) });
    const toggle = await screen.findByRole<HTMLInputElement>('switch');
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(false);
    await act(async () => answer(Response.json({ ...robin, showOnline: false })));
    expect(toggle.checked).toBe(false);
  });

  it('says so when the switch is not saved', async () => {
    show({ 'PATCH /api/me': broken });
    fireEvent.click(await screen.findByRole('switch'));
    expect(await alert()).toContain('not saved');
    expect(screen.getByRole<HTMLInputElement>('switch').checked).toBe(true);
  });

  it('links to the privacy page', () => {
    show({});
    expect(screen.getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe('/privacy');
  });

  it('offers to install the app', async () => {
    show({});
    await button('Sign out');
    const prompt = vi.fn(() => Promise.resolve());
    act(() => {
      window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt }));
    });
    await press('Install the app');
    expect(prompt).toHaveBeenCalledOnce();
  });

  it('signs out and leads Home', async () => {
    const { onHome } = show({ 'POST /api/auth/signout': done });
    await press('Sign out');
    await waitFor(() => expect(onHome).toHaveBeenCalledOnce());
    expect(screen.queryByText('Robin')).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('stays and says so when the sign-out fails', async () => {
    const { onHome } = show({ 'POST /api/auth/signout': broken });
    await press('Sign out');
    expect(await alert()).toContain('Sign-out did not work');
    expect((await button('Sign out')).disabled).toBe(false);
    expect(onHome).not.toHaveBeenCalled();
  });

  it('deletes only after a second press, then leads Home', async () => {
    const { calls, onHome } = show({ 'DELETE /api/me': done });
    await press('Delete account');
    expect(screen.getByRole('dialog').textContent).toContain('name and your sign-in are deleted');
    expect(deletes(calls)).toHaveLength(0);
    await press('Delete my account');
    await waitFor(() => expect(onHome).toHaveBeenCalledOnce());
    expect(deletes(calls)).toHaveLength(1);
    expect(window.location.hash).toBe('');
  });

  it.each([
    ['Cancel', async () => press('Cancel')],
    ['Escape', async () => void fireEvent.keyDown(document.body, { key: 'Escape' })],
  ])('closes the delete sheet with %s', async (_, close) => {
    const { calls } = show({});
    await press('Delete account');
    await close();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(deletes(calls)).toHaveLength(0);
  });

  it('cannot close the delete sheet while it deletes', async () => {
    show({ 'DELETE /api/me': () => new Promise<Response>(() => {}) });
    await press('Delete account');
    await press('Delete my account');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeDefined();
    expect((await button('Cancel')).disabled).toBe(true);
    expect((await button('Delete my account')).disabled).toBe(true);
  });

  it('says that a failed delete could not be confirmed', async () => {
    const { onHome } = show({ 'DELETE /api/me': broken });
    await press('Delete account');
    await press('Delete my account');
    expect(await alert()).toContain('could not confirm');
    await press('Cancel');
    expect(screen.getByText('Robin')).toBeDefined();
    expect(onHome).not.toHaveBeenCalled();
  });

  it('says that open games have to end before the account can go', async () => {
    show({ 'DELETE /api/me': () => Response.json({ error: 'open-games' }, { status: 409 }) });
    await press('Delete account');
    await press('Delete my account');
    expect(await alert()).toBe('You have open games. Finish, resign or cancel them first.');
    expect(screen.getByText('Robin')).toBeDefined();
  });

  it.each([
    ['Sign out', async () => press('Sign out')],
    [
      'Delete account',
      async () => {
        await press('Delete account');
        await press('Delete my account');
      },
    ],
  ])('forgets the games made on this device after %s', async (_, leave) => {
    localStorage.setItem('fourfold.made', JSON.stringify(['abc']));
    const { onHome } = show({ 'POST /api/auth/signout': done, 'DELETE /api/me': done });
    await leave();
    await waitFor(() => expect(onHome).toHaveBeenCalledOnce());
    expect(localStorage.getItem('fourfold.made')).toBeNull();
  });

  it('goes to the sign-in, not Home, when a delete is not authenticated', async () => {
    const { onHome } = show({ 'DELETE /api/me': () => new Response(null, { status: 401 }) });
    await press('Delete account');
    await press('Delete my account');
    await waitFor(() => expect(window.location.hash).toBe('#/signin?returnTo=%23%2Fprofile'));
    expect(onHome).not.toHaveBeenCalled();
  });

  it('does not lead Home after the player left during a sign-out', async () => {
    let answer: (response: Response) => void = () => {};
    fakeServer({
      'GET /api/me': me,
      'POST /api/auth/signout': () => new Promise<Response>((resolve) => (answer = resolve)),
    });
    const onHome = vi.fn();
    const { unmount } = render(<ProfileScreen onHome={onHome} />);
    await press('Sign out');
    unmount();
    await act(async () => answer(done()));
    expect(onHome).not.toHaveBeenCalled();
  });

  it('goes to the sign-in and back when signed out', async () => {
    show({ 'GET /api/me': () => new Response(null, { status: 401 }) });
    await waitFor(() => expect(window.location.hash).toBe('#/signin?returnTo=%23%2Fprofile'));
  });

  it('offers to try again while the server is away', async () => {
    let away = true;
    show({ 'GET /api/me': () => (away ? broken() : me()) });
    const retry = await button('Try again');
    away = false;
    fireEvent.click(retry);
    expect(await screen.findByText('Robin')).toBeDefined();
  });
});
