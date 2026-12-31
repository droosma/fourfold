import { describe, expect, it, vi } from 'vitest';

import source from '../../public/sw.js?raw';

function worker() {
  const handlers: Record<string, () => void> = {};
  const scope = {
    addEventListener: (type: string, handler: () => void) => {
      handlers[type] = handler;
    },
    skipWaiting: vi.fn(),
  };
  new Function('self', source)(scope);
  return { handlers, scope };
}

describe('the service worker', () => {
  it('takes over at once', () => {
    const { handlers, scope } = worker();
    handlers['install']!();
    expect(scope.skipWaiting).toHaveBeenCalledOnce();
  });

  it('answers no request and caches nothing', () => {
    expect(Object.keys(worker().handlers)).toEqual(['install']);
    expect(source).not.toMatch(/caches|importScripts/);
  });
});
