import { vi } from 'vitest';

export const PUSH_KEY = 'AQAB';

type Options = {
  permission?: NotificationPermission;
  answer?: NotificationPermission;
  shown?: string[];
  existingKey?: number[];
};

export function fakePush(options: Options = {}) {
  const { permission = 'default', answer = 'granted', shown = [], existingKey } = options;
  const unsubscribe = vi.fn(async () => {
    subscribed = null;
    return true;
  });
  const made = (key = [1, 0, 1]) => ({
    endpoint: 'https://fcm.googleapis.com/device',
    options: { applicationServerKey: new Uint8Array(key).buffer },
    toJSON: () => ({
      endpoint: 'https://fcm.googleapis.com/device',
      keys: { p256dh: 'p', auth: 'a' },
    }),
    unsubscribe,
  });
  let subscribed: ReturnType<typeof made> | null = existingKey ? made(existingKey) : null;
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
