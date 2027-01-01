import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dropSubscription, forgetNoTurns, keep, syncSubscription } from '../data/push';
import { fakeServer, robin } from '../test/fakeServer';
import { fakePush, PUSH_KEY } from '../test/fakePush';
import { NotificationOffer, NotificationSetting } from './NotificationSetting';

const done = () => new Response(null, { status: 204 });

function server(publicKey: string | null = PUSH_KEY) {
  return fakeServer({
    'GET /api/me': () => Response.json(robin),
    'GET /api/push': () => Response.json({ publicKey }),
    'PUT /api/me/push': done,
    'DELETE /api/me/push': done,
  });
}

const show = () => render(<NotificationSetting playerId="p1" />);
const button = (name: string) => screen.findByRole<HTMLButtonElement>('button', { name });
const yourTurn = () => screen.findByRole<HTMLInputElement>('switch', { name: 'Your turn' });
const changes = (calls: ReturnType<typeof server>) =>
  calls.filter(({ path }) => path === '/api/me/push');

async function turnOn() {
  fireEvent.click(await button('Turn on notifications'));
  await button('Turn off notifications');
}

afterEach(async () => {
  cleanup();
  await dropSubscription();
  vi.unstubAllGlobals();
  keep('fourfold.push', null);
  forgetNoTurns('p1');
});

describe('NotificationSetting', () => {
  it('offers nothing when the server has no keys', async () => {
    fakePush();
    const calls = server(null);
    const { container } = show();
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container.textContent).toBe('');
  });

  it('turns notifications on and off', async () => {
    const { unsubscribe } = fakePush();
    const calls = server();
    show();
    await turnOn();
    expect(changes(calls).at(-1)).toMatchObject({ method: 'PUT', body: { turns: true } });

    fireEvent.click(await button('Turn off notifications'));
    await button('Turn on notifications');
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(changes(calls).at(-1)).toMatchObject({
      method: 'DELETE',
      body: { endpoint: 'https://fcm.googleapis.com/device' },
    });
  });

  it('subscribes again when the server has another key', async () => {
    const { unsubscribe, registration } = fakePush({ permission: 'granted', existingKey: [9] });
    localStorage.setItem('fourfold.push', 'p1');
    const calls = server();
    show();
    await turnOn();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(registration.pushManager.subscribe).toHaveBeenCalledOnce();
    expect(changes(calls)).toMatchObject([{ method: 'PUT' }]);
  });

  it('keeps the own switch for your turn', async () => {
    fakePush();
    const calls = server();
    show();
    await turnOn();
    fireEvent.click(await yourTurn());
    await waitFor(async () => expect((await yourTurn()).checked).toBe(false));
    expect(changes(calls).at(-1)).toMatchObject({ method: 'PUT', body: { turns: false } });

    cleanup();
    show();
    expect((await yourTurn()).checked).toBe(false);
  });

  it('says how to allow blocked notifications', async () => {
    fakePush({ permission: 'denied' });
    server();
    show();
    expect(await screen.findByText(/blocked.*allow them for this site/)).toBeDefined();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the blocked text when the player refuses', async () => {
    fakePush({ answer: 'denied' });
    server();
    show();
    fireEvent.click(await button('Turn on notifications'));
    expect(await screen.findByText(/Notifications are blocked/)).toBeDefined();
  });

  it('tells an iPhone browser to install the app first', async () => {
    vi.stubGlobal('navigator', { userAgent: 'iPhone Safari/605' });
    server();
    show();
    expect(await screen.findByText(/install Fourfold first/)).toBeDefined();
  });

  it('says that turning on did not work', async () => {
    fakePush();
    fakeServer({ 'GET /api/push': () => Response.json({ publicKey: PUSH_KEY }) });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    show();
    fireEvent.click(await button('Turn on notifications'));
    expect((await screen.findByRole('alert')).textContent).toBe('That did not work. Try again.');
  });

  it('stores the device again for a new session', async () => {
    fakePush();
    const calls = server();
    show();
    await turnOn();
    await syncSubscription('p1');
    expect(changes(calls)).toHaveLength(2);
  });

  it('does not store a device that was made for an older server key', async () => {
    fakePush({ permission: 'granted', existingKey: [9] });
    localStorage.setItem('fourfold.push', 'p1');
    const calls = server();
    await syncSubscription('p1');
    expect(calls.map(({ path }) => path)).toEqual(['/api/push']);
  });

  it('sends nothing when the server fails, and tries again later', async () => {
    fakePush({ permission: 'granted', existingKey: [9] });
    localStorage.setItem('fourfold.push', 'p1');
    let fails = true;
    const calls = fakeServer({
      'GET /api/push': () =>
        fails ? new Response(null, { status: 500 }) : Response.json({ publicKey: PUSH_KEY }),
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(syncSubscription('p1')).resolves.toBeUndefined();
    expect(calls.map(({ method }) => method)).toEqual(['GET']);

    const { container } = show();
    await waitFor(() =>
      expect(warn).toHaveBeenCalledWith(
        'Could not read the notification setting',
        expect.any(Error),
      ),
    );
    expect(container.textContent).toBe('');

    cleanup();
    fails = false;
    show();
    expect(await button('Turn on notifications')).toBeDefined();
    const loads = calls.length;
    await syncSubscription('p1');
    expect(calls).toHaveLength(loads + 1);
  });

  it('has a heading', async () => {
    fakePush();
    server();
    show();
    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeDefined();
  });

  it('works in a browser that refuses to store anything', async () => {
    fakePush();
    const calls = server();
    const refuse = () => {
      throw new DOMException('refused', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, removeItem: refuse });
    show();
    await turnOn();
    fireEvent.click(await yourTurn());
    await waitFor(async () => expect((await yourTurn()).checked).toBe(false));
    expect(changes(calls).at(-1)).toMatchObject({ method: 'PUT', body: { turns: false } });
  });

  it('ends the device of another player', async () => {
    const { unsubscribe } = fakePush();
    server();
    show();
    await turnOn();
    await syncSubscription('p2');
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});

describe('NotificationOffer', () => {
  const offer = /Hear when it is your turn/;

  it('offers one time', async () => {
    fakePush();
    server();
    render(<NotificationOffer />);
    expect(await screen.findByText(offer)).toBeDefined();
    fireEvent.click(await button('Not now'));
    expect(screen.queryByText(offer)).toBeNull();

    cleanup();
    const calls = server();
    render(<NotificationOffer />);
    await waitFor(() => expect(calls.map(({ path }) => path)).toContain('/api/push'));
    expect(screen.queryByText(offer)).toBeNull();
  });

  it('turns your turn on again for a player who accepts', async () => {
    fakePush();
    const calls = server();
    localStorage.setItem(`fourfold.push.noturns.${robin.id}`, '1');
    render(<NotificationOffer />);
    fireEvent.click(await button('Turn on notifications'));
    await waitFor(() => expect(screen.queryByText(offer)).toBeNull());
    expect(changes(calls).at(-1)).toMatchObject({ method: 'PUT', body: { turns: true } });
  });

  it('goes once notifications are on', async () => {
    fakePush();
    server();
    render(<NotificationOffer />);
    fireEvent.click(await button('Turn on notifications'));
    await waitFor(() => expect(screen.queryByText(offer)).toBeNull());
  });
});
