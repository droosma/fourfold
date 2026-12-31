import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { devPorts, e2ePorts } from './dev-ports.mjs';

beforeEach(() => {
  vi.stubEnv('WEB_PORT', '');
  vi.stubEnv('SERVER_PORT', '');
  vi.stubEnv('BUILT_PORT', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('devPorts', () => {
  it('keeps the usual ports when none is given', () => {
    expect(devPorts()).toEqual({ web: 5173, server: 8787, built: 4173 });
  });

  it('takes the ports from the environment', () => {
    vi.stubEnv('WEB_PORT', '4001');
    vi.stubEnv('SERVER_PORT', '4002');
    vi.stubEnv('BUILT_PORT', '4003');
    expect(devPorts()).toEqual({ web: 4001, server: 4002, built: 4003 });
  });

  it.each(['http', '0', '65536', '80.5'])('refuses %s as a port', (value) => {
    vi.stubEnv('SERVER_PORT', value);
    expect(() => devPorts()).toThrow(`SERVER_PORT is not a port: ${value}`);
  });
});

describe('e2ePorts', () => {
  it('takes three different free ports and puts them into the environment', async () => {
    const ports = await e2ePorts();
    expect(new Set(Object.values(ports)).size).toBe(3);
    expect(devPorts()).toEqual(ports);
    await expect(e2ePorts()).resolves.toEqual(ports);
  });

  it('keeps a port that is given', async () => {
    vi.stubEnv('WEB_PORT', '4001');
    await expect(e2ePorts()).resolves.toMatchObject({ web: 4001 });
  });
});
