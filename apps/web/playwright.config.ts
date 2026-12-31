import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

import { defineConfig, devices } from '@playwright/test';

import { e2ePorts } from '../../scripts/dev-ports.mjs';

const ports = await e2ePorts();
const app = `http://localhost:${ports.web}`;
export const BUILT_URL = `http://127.0.0.1:${ports.built}`;

// The local data of this run. The workers load this file again and find it set.
if (!process.env['E2E_STATE_DIR']) {
  const created = mkdtempSync(join(tmpdir(), 'fourfold-e2e-'));
  process.on('exit', () => rmSync(created, { recursive: true, force: true }));
  process.env['E2E_STATE_DIR'] = created;
}

export default defineConfig({
  testDir: 'e2e',
  timeout: 180_000,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: app,
    viewport: { width: 360, height: 640 },
    hasTouch: true,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npm run dev',
      cwd: '../..',
      // Through the proxy: a game needs both the app and the server.
      url: `${app}/api/health`,
      reuseExistingServer: false,
    },
    {
      command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${ports.built} --strictPort`,
      url: BUILT_URL,
      reuseExistingServer: false,
    },
  ],
});
