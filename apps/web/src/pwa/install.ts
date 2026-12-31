import { useSyncExternalStore } from 'react';

type InstallPrompt = Event & { prompt(): Promise<unknown> };

export type InstallKind = 'prompt' | 'iphone' | 'installed' | 'none';

let offer: InstallPrompt | null = null;
let added = false;
const listeners = new Set<() => void>();

function keep(next: InstallPrompt | null): void {
  offer = next;
  for (const listener of listeners) listener();
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  keep(event as InstallPrompt);
});
window.addEventListener('appinstalled', () => {
  added = true;
  keep(null);
});

export const standalone = (): boolean =>
  (navigator as { standalone?: boolean }).standalone === true ||
  window.matchMedia?.('(display-mode: standalone)').matches === true;

export const iphoneBrowser = (): boolean =>
  /iPhone|iPod/.test(navigator.userAgent) && navigator.userAgent.includes('Safari/');

function installKind(): InstallKind {
  if (added || standalone()) return 'installed';
  if (offer !== null) return 'prompt';
  return iphoneBrowser() ? 'iphone' : 'none';
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function install(): Promise<void> {
  const current = offer;
  if (current === null) return;
  keep(null);
  try {
    await current.prompt();
  } catch (error) {
    console.warn('The install dialog did not open', error);
  }
}

export function useInstall(): { kind: InstallKind; install(): Promise<void> } {
  return { kind: useSyncExternalStore(subscribe, installKind), install };
}

export function registerServiceWorker(production: boolean): void {
  if (!production || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch((error: unknown) => {
    console.warn('The service worker did not register', error);
  });
  navigator.serviceWorker.addEventListener?.('message', (event) => {
    const data = event.data as { type?: unknown; hash?: unknown } | null;
    if (data?.type === 'open' && typeof data.hash === 'string') window.location.hash = data.hash;
  });
  navigator.serviceWorker.startMessages?.();
}
