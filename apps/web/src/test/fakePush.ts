import { vi } from 'vitest';

export const PUSH_KEY = 'AQAB';

type Options = {
  permission?: NotificationPermission;
  answer?: NotificationPermission;
  shown?: string[];
};

export function fakePush({ permission = 'default', answer = 'granted', shown = [] }: Options = {}) {
  let subscribed: ReturnType<typeof made> | null = null;
  const unsubscribe = vi.fn(async () => {
    subscribed = null;
    return true;
  });
  const made = () => ({
    endpoint: 'https://fcm.googleapis.com/device',
    options: { applicationServerKey: new Uint8Array([1, 0, 1]).buffer },
    toJSON: () => ({
      endpoint: 'https://fcm.googleapis.com/device',
      keys: { p256dh: 'p', auth: 'a' },
    }),
    unsubscribe,
  });
  const notifications = shown.map((tag) => ({ tag, close: vi.fn() }));
  const registration = {
    pushManager: {
      getSubscription: async () => subscribed,
      subscribe: vi.fn(async () => (subscribed = made())),
    },
    getNotifications: async () => notifications,
  };
  const notification = {
    permission,
    requestPermission: vi.fn(async () => (notification.permission = answer)),
  };
  vi.stubGlobal('Notification', notification);
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('navigator', {
    userAgent: 'test',
    serviceWorker: { getRegistration: async () => registration },
  });
  return { notifications, unsubscribe, registration, notification };
}
