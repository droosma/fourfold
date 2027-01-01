import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

import { devPorts } from '../../scripts/dev-ports.mjs';

const ports = devPorts();
const stateDir = process.env['E2E_STATE_DIR'];
const [everyPath = ''] = readFileSync(join(import.meta.dirname, 'public/_headers'), 'utf8').split(
  '\n\n',
);
const siteHeaders = Object.fromEntries(
  [...everyPath.matchAll(/^ {2}([\w-]+): (.+)$/gm)].map(([, name, value]) => [name, value]),
);

// The built site and its host answer /privacy with privacy.html. The dev server
// would answer it with the app.
const privacyPage: Plugin = {
  name: 'privacy-page',
  configureServer(server) {
    server.middlewares.use((request, _response, next) => {
      if (request.url === '/privacy') request.url = '/privacy.html';
      next();
    });
  },
};

export default defineConfig({
  plugins: [react(), privacyPage],
  // A test run has its own cache. It also holds the lock that lets only one dev
  // server of a project run.
  ...(stateDir ? { cacheDir: join(stateDir, 'vite') } : {}),
  build: { assetsInlineLimit: 0 },
  preview: { headers: siteHeaders },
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
    testTimeout: 15_000,
  },
});
