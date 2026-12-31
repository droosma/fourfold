import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'packages', include: ['packages/*/src/**/*.test.ts'] } },
      'apps/*',
      // Node scripts: the server's own project runs in the Workers runtime.
      { test: { name: 'server-scripts', include: ['apps/server/scripts/**/*.test.ts'] } },
      { test: { name: 'scripts', include: ['scripts/**/*.test.ts'] } },
    ],
  },
});
