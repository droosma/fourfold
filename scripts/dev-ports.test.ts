import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { devPorts } from './dev-ports.mjs';

beforeEach(() => {
  vi.stubEnv('WEB_PORT', '');
  vi.stubEnv('SERVER_PORT', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('devPorts', () => {
  it('keeps the usual ports when none is given', () => {
    expect(devPorts()).toEqual({ web: 5173, server: 8787 });
  });

  it('takes the ports from the environment', () => {
    vi.stubEnv('WEB_PORT', '4001');
    vi.stubEnv('SERVER_PORT', '4002');
    expect(devPorts()).toEqual({ web: 4001, server: 4002 });
  });

  it.each(['http', '0', '65536', '80.5'])('refuses %s as a port', (value) => {
    vi.stubEnv('SERVER_PORT', value);
    expect(() => devPorts()).toThrow(`SERVER_PORT is not a port: ${value}`);
  });
});
