// The ports of the local web app and server, read in this one place.

import { once } from 'node:events';
import { createServer } from 'node:net';
import process from 'node:process';

const DEFAULTS = { WEB_PORT: 5173, SERVER_PORT: 8787, BUILT_PORT: 4173 };

/** @param {keyof typeof DEFAULTS} name */
function readPort(name) {
  const value = process.env[name];
  if (!value) {
    return DEFAULTS[name];
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} is not a port: ${value}`);
  }
  return port;
}

export const devPorts = () => ({
  web: readPort('WEB_PORT'),
  server: readPort('SERVER_PORT'),
  built: readPort('BUILT_PORT'),
});

/** The ports of a test run: each one that is not set is a free one. They go
 *  into the environment, so that the processes of the run use the same. */
export async function e2ePorts() {
  const unset = /** @type {const} */ (['WEB_PORT', 'SERVER_PORT', 'BUILT_PORT']).filter(
    (name) => !process.env[name],
  );
  // All stay open until each has a port, so that no two get the same one.
  const probes = await Promise.all(
    unset.map(async (name) => {
      const probe = createServer().listen(0, '127.0.0.1');
      await once(probe, 'listening');
      return { name, probe };
    }),
  );
  for (const { name, probe } of probes) {
    const address = probe.address();
    if (address === null || typeof address === 'string') {
      throw new Error('no free port');
    }
    process.env[name] = String(address.port);
    probe.close();
  }
  return devPorts();
}
