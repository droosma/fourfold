import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import process from 'node:process';

import { devPorts } from '../../../scripts/dev-ports.mjs';

const ports = devPorts();
const wranglerPackage = createRequire(import.meta.url).resolve('wrangler/package.json');
const wrangler = join(dirname(wranglerPackage), 'bin', 'wrangler.js');
const stateDir = process.env['E2E_STATE_DIR'];
const state = stateDir ? ['--persist-to', stateDir] : [];
// Runs that start together can find the same free inspector port: 0 cannot clash.
const inspector = stateDir ? ['--inspector-port', '0'] : [];

if (existsSync(join(import.meta.dirname, '..', 'migrations'))) {
  const migration = spawnSync(
    process.execPath,
    [wrangler, 'd1', 'migrations', 'apply', 'DB', '--local', ...state],
    { input: 'y\n', stdio: ['pipe', 'inherit', 'inherit'] },
  );
  if (migration.status !== 0) {
    process.exit(migration.status ?? 1);
  }
}

const child = spawn(
  process.execPath,
  [
    wrangler,
    'dev',
    ...state,
    ...inspector,
    '--port',
    String(ports.server),
    '--var',
    `APP_ORIGIN:http://localhost:${ports.web}`,
    '--var',
    'DEV_SIGN_IN:true',
  ],
  { stdio: 'inherit' },
);
for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
  process.on(signal, () => child.kill(signal));
}
child.on('exit', (code) => process.exit(code ?? 1));
