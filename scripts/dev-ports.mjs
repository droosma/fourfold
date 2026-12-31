// The ports of the local web app and server, read in this one place.

import process from 'node:process';

const DEFAULTS = { WEB_PORT: 5173, SERVER_PORT: 8787 };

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

export const devPorts = () => ({ web: readPort('WEB_PORT'), server: readPort('SERVER_PORT') });
