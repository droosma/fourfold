/* global self, URL */

self.addEventListener('install', () => {
  self.skipWaiting();
});

async function show({ body, tag }) {
  const hour = new Date().getHours();
  await self.registration.showNotification('Fourfold', {
    body,
    tag,
    ...(tag.startsWith('turn:') && { renotify: true }),
    silent: hour >= 22 || hour < 8,
    icon: '/icons/icon-192.png',
  });
}

self.addEventListener('push', (event) => {
  event.waitUntil(show(event.data.json()));
});

// An invite and a rematch open My games: opening the game itself would accept it.
function hashOf(tag) {
  const [kind, id] = tag.split(':');
  if (kind === 'turn' || kind === 'match') return `#/game/${id}`;
  return kind.startsWith('friend') ? '#/friends' : '#/games';
}

// Only a window with the app (path `/`) listens: a static page does not.
async function open(hash) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const app = windows.find((client) => new URL(client.url).pathname === '/');
  if (!app) {
    await self.clients.openWindow(`/${hash}`);
    return;
  }
  app.postMessage({ type: 'open', hash });
  await app.focus();
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(open(hashOf(event.notification.tag)));
});
