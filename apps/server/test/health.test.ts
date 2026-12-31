import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import worker from '../src/index.js';

afterEach(() => vi.restoreAllMocks());

describe('worker', () => {
  it('answers GET /api/health with the version', async () => {
    const response = await SELF.fetch('https://example.com/api/health');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, version: env.CF_VERSION.id });
  });

  it('answers 503 without the detail when the database fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const DB = {
      prepare: () => {
        throw new Error('D1_ERROR: secret detail');
      },
    } as unknown as D1Database;
    const request = new Request('https://example.com/api/health');

    const response = await worker.fetch(request, { ...env, DB });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, failed: 'database' });
  });

  it('answers 503 when the newest migration is not there', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const newest = env.TEST_MIGRATIONS.at(-1)!.name;
    const rename = (from: string, to: string) =>
      env.DB.prepare('UPDATE d1_migrations SET name = ? WHERE name = ?').bind(to, from).run();
    await rename(newest, 'not-applied');

    const response = await SELF.fetch('https://example.com/api/health');
    await rename('not-applied', newest);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, failed: 'database' });
  });

  it('answers 404 for any other request', async () => {
    const unknownPath = await SELF.fetch('https://example.com/api/nope');
    const wrongMethod = await SELF.fetch('https://example.com/api/health', { method: 'POST' });

    expect(unknownPath.status).toBe(404);
    expect(wrongMethod.status).toBe(404);
  });
});
