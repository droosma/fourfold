import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPHONE_IN_APP =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

const button = () => screen.queryByRole('button', { name: 'Install the app' });
const steps = () => screen.queryByText('Add to Home Screen');

function offerInstall(prompt = vi.fn(() => Promise.resolve())) {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

const appInstalled = () =>
  act(() => {
    window.dispatchEvent(new Event('appinstalled'));
  });

const onBrowser = (userAgent: string) =>
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);

const standaloneDisplay = () =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(display-mode: standalone)',
  }));

let InstallOffer: typeof import('./InstallOffer').InstallOffer;
let registerServiceWorker: typeof import('./install').registerServiceWorker;

beforeEach(async () => {
  vi.resetModules();
  ({ InstallOffer } = await import('./InstallOffer'));
  ({ registerServiceWorker } = await import('./install'));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('InstallOffer', () => {
  it('shows nothing on a browser that cannot install', () => {
    const { container } = render(<InstallOffer />);
    expect(container.textContent).toBe('');
  });

  it('shows the button for an offer, and asks the browser once', async () => {
    render(<InstallOffer />);
    const event = offerInstall();
    expect(event.defaultPrevented).toBe(true);

    await act(async () => button()!.click());

    expect(event.prompt).toHaveBeenCalledOnce();
    expect(button()).toBeNull();
  });

  it('shows the button for an offer that came before the screen', () => {
    offerInstall();
    render(<InstallOffer />);
    expect(button()).not.toBeNull();
  });

  it('warns when the dialog does not open', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<InstallOffer />);
    offerInstall(vi.fn(() => Promise.reject(new Error('no'))));

    await act(async () => button()!.click());

    expect(warn).toHaveBeenCalledOnce();
  });

  it('gives the steps on an iPhone', () => {
    onBrowser(IPHONE_SAFARI);
    render(<InstallOffer />);

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(steps()).not.toBeNull();
    expect(button()).toBeNull();
  });

  it('shows nothing in the browser inside another app on an iPhone', () => {
    onBrowser(IPHONE_IN_APP);
    const { container } = render(<InstallOffer />);
    expect(container.textContent).toBe('');
  });

  it('drops the offer when the app gets installed', () => {
    const { container } = render(<InstallOffer />);
    offerInstall();
    appInstalled();
    expect(container.textContent).toBe('');
  });

  it('shows nothing in the app on the home screen of an iPhone', () => {
    vi.stubGlobal('navigator', { userAgent: IPHONE_SAFARI, standalone: true });
    const { container } = render(<InstallOffer />);
    expect(container.textContent).toBe('');
  });

  it('shows nothing in an installed app, also with an offer', () => {
    standaloneDisplay();
    const { container } = render(<InstallOffer />);
    offerInstall();
    expect(container.textContent).toBe('');
  });
});

describe('registerServiceWorker', () => {
  const register = vi.fn(() => Promise.resolve());

  beforeEach(() => {
    register.mockClear();
    vi.stubGlobal('navigator', { serviceWorker: { register } });
  });

  it('registers the worker in a production build', () => {
    registerServiceWorker(true);
    expect(register).toHaveBeenCalledExactlyOnceWith('/sw.js');
  });

  it('goes where a tapped notification leads', () => {
    let tell: (event: { data: unknown }) => void = () => {};
    vi.stubGlobal('navigator', {
      serviceWorker: {
        register,
        addEventListener: (_type: string, listener: typeof tell) => (tell = listener),
      },
    });
    registerServiceWorker(true);
    tell({ data: { type: 'open', hash: '#/game/abc' } });
    expect(window.location.hash).toBe('#/game/abc');
  });

  it('registers no worker in development', () => {
    registerServiceWorker(false);
    expect(register).not.toHaveBeenCalled();
  });

  it('does nothing in a browser without service workers', () => {
    vi.stubGlobal('navigator', {});
    expect(() => registerServiceWorker(true)).not.toThrow();
  });

  it('warns when the worker does not register', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    register.mockRejectedValueOnce(new Error('no'));

    registerServiceWorker(true);

    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
  });
});
