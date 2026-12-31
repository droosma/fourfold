import { join } from 'node:path';
import process from 'node:process';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

import { devPorts } from '../../scripts/dev-ports.mjs';

const ports = devPorts();
const stateDir = process.env['E2E_STATE_DIR'];

export default defineConfig({
  plugins: [react()],
  // A test run has its own cache. It also holds the lock that lets only one dev
  // server of a project run.
  ...(stateDir ? { cacheDir: join(stateDir, 'vite') } : {}),
  server: {
    port: ports.web,
    // A given port is never swapped for another: a test run waits on it.
    strictPort: Boolean(process.env['WEB_PORT']),
    // `wrangler dev` of apps/server, so the app and the API share one origin.
    proxy: { '/api': { target: `http://localhost:${ports.server}`, ws: true } },
  },
  test: {
    name: 'web',
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
});
