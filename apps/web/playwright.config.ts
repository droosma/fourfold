import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 5187);
const url = `http://127.0.0.1:${port}`;
const builtPort = port + 1000;
export const BUILT_URL = `http://127.0.0.1:${builtPort}`;

export default defineConfig({
  testDir: 'e2e',
  timeout: 180_000,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: url,
    viewport: { width: 360, height: 640 },
    hasTouch: true,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
      url,
      reuseExistingServer: false,
    },
    {
      command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${builtPort} --strictPort`,
      url: BUILT_URL,
      reuseExistingServer: false,
    },
  ],
});
