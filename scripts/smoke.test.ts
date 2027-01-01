import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { line, smoke } from './smoke.mjs';

const SITE = 'https://fourfold.example.workers.dev';

const googleRedirect = (callback = `${SITE}/api/auth/google/callback`) =>
  new Response(null, {
    status: 302,
    headers: {
      Location: `https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=${encodeURIComponent(callback)}`,
    },
  });

const PAGE =
  '<script type="module" crossorigin src="/assets/index-a1.js"></script><div id="root"></div>';

const site: Record<string, () => Response> = {
  '/': () => new Response(PAGE),
  '/assets/index-a1.js': () =>
    new Response('', { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } }),
  '/assets/missing.js': () => new Response('Not found', { status: 404 }),
  '/api/health': () => Response.json({ ok: true, version: 'v1' }),
  '/api/me': () => new Response('Unauthorized', { status: 401 }),
  '/api/me?dev=Ana': () => new Response('Unauthorized', { status: 401 }),
  '/api/auth/google/start': () => googleRedirect(),
  '/api/auth/config': () => Response.json({ dev: false, google: true }),
};

async function run(
  broken: Record<string, (round: number) => Response> = {},
  url = SITE,
  version?: string,
) {
  let time = 0;
  let round = 0;
  const results = await smoke(url, {
    version,
    fetch: async (input) => {
      const path = String(input).slice(SITE.length);
      return (broken[path] ?? site[path]!)(round);
    },
    now: () => time,
    sleep: async (ms) => {
      time += ms;
      round += 1;
    },
  });
  const failed = results.filter((result) => result.error !== null).map(line);
  return { results, failed, time };
}

describe('smoke', () => {
  it('passes every check on a healthy site, at once', async () => {
    const { results, failed, time } = await run({}, `${SITE}/`);

    expect(results).toHaveLength(9);
    expect(failed).toEqual([]);
    expect(time).toBe(0);
  });

  it.each<[string, string, () => Response, string]>([
    [
      'a bundle that is the page',
      '/assets/index-a1.js',
      () => new Response(PAGE, { headers: { 'Content-Type': 'text/html' } }),
      'the bundle of the page is JavaScript: it is served as text/html',
    ],
    [
      'a page for a missing file',
      '/assets/missing.js',
      () => new Response(PAGE),
      'a missing file gives 404: status 200, expected 404',
    ],
    [
      'a failed database',
      '/api/health',
      () => Response.json({ ok: false, failed: 'database' }, { status: 503 }),
      '/api/health is ok: status 503, expected 200',
    ],
    [
      'a health answer that is not ok',
      '/api/health',
      () => Response.json({ ok: false }),
      '/api/health is ok: ok is not true',
    ],
    [
      'a player without sign-in',
      '/api/me',
      () => Response.json({}),
      '/api/me gives 401: status 200, expected 401',
    ],
    [
      'a dev player',
      '/api/me?dev=Ana',
      () => Response.json({}),
      '/api/me?dev=Ana gives 401: status 200, expected 401',
    ],
    [
      'no Google sign-in',
      '/api/auth/google/start',
      () => new Response(null, { status: 503 }),
      '/api/auth/google/start redirects to Google: status 503, expected 302',
    ],
    [
      'a redirect to elsewhere',
      '/api/auth/google/start',
      () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/' } }),
      '/api/auth/google/start redirects to Google: redirects to https://evil.example',
    ],
    [
      'a wrong callback',
      '/api/auth/google/start',
      () => googleRedirect('http://localhost:5173/api/auth/google/callback'),
      '/api/auth/google/start redirects to Google: callback is http://localhost:5173/api/auth/google/callback',
    ],
    [
      'an open developer sign-in',
      '/api/auth/config',
      () => Response.json({ dev: true, google: true }),
      '/api/auth/config says dev: false: the developer sign-in is open',
    ],
    [
      'missing Google keys',
      '/api/auth/config',
      () => Response.json({ dev: false, google: false }),
      '/api/auth/config says google: true: the Google keys are missing',
    ],
  ])('fails only that check for %s', async (_case, path, answer, expected) => {
    const { failed, time } = await run({ [path]: answer });

    expect(failed).toEqual([`FAIL ${expected}`]);
    expect(time).toBeGreaterThan(50_000);
    expect(time).toBeLessThan(60_000);
  });

  it.each([
    ['another page', 'hello', ['/ gives the app: the page is not the app']],
    ['a page without a bundle', '<div id="root"></div>', []],
  ])('fails for %s', async (_case, page, others) => {
    const { failed } = await run({ '/': () => new Response(page) });

    expect(failed).toEqual([
      ...others.map((other) => `FAIL ${other}`),
      'FAIL the bundle of the page is JavaScript: the page names no bundle',
    ]);
  });

  it('passes when the site comes up within the minute', async () => {
    const { failed, time } = await run({
      '/api/health': (round) =>
        round < 3 ? new Response(null, { status: 500 }) : site['/api/health']!(),
    });

    expect(failed).toEqual([]);
    expect(time).toBe(6000);
  });

  const health = (version: string) => () => Response.json({ ok: true, version });

  it('passes when the old version answers first and then the expected one', async () => {
    const { failed, time } = await run(
      { '/api/health': (round) => health(round < 3 ? 'v1' : 'v2')() },
      SITE,
      'v2',
    );

    expect(failed).toEqual([]);
    expect(time).toBe(6000);
  });

  it('fails when only the old version answers until the time limit', async () => {
    const { failed, time } = await run({ '/api/health': health('v1') }, SITE, 'v2');

    expect(failed).toEqual(['FAIL /api/health is ok: version is v1, not v2']);
    expect(time).toBeGreaterThan(50_000);
    expect(time).toBeLessThan(60_000);
  });

  it('accepts any version, at once, when it expects none', async () => {
    const { failed, time } = await run({ '/api/health': health('old') });

    expect(failed).toEqual([]);
    expect(time).toBe(0);
  });

  it('gives a request 10 seconds, and less at the end of the minute', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');

    await run({ '/api/me': () => new Response(null) });

    const limits = timeout.mock.calls.map(([ms]) => ms);
    timeout.mockRestore();
    expect(limits[0]).toBe(10_000);
    expect(limits.at(-1)).toBeLessThan(10_000);
    expect(Math.min(...limits)).toBeGreaterThanOrEqual(1000);
  });

  it('ends a request that gets no answer', async () => {
    let calls = 0;
    const results = await smoke(SITE, {
      now: () => (calls++ === 0 ? 0 : 60_000),
      fetch: (_input, init) =>
        new Promise((_resolve, reject) => {
          init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason));
        }),
    });

    expect(results.map((result) => result.error)).toEqual(
      Array(9).fill(expect.stringContaining('timeout')),
    );
  });

  it('reports why a request did not get through', async () => {
    const { failed } = await run({
      '/api/me': () => {
        throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') });
      },
    });

    expect(failed).toEqual(['FAIL /api/me gives 401: fetch failed: connect ECONNREFUSED']);
  });
});

describe('smoke against a local server', () => {
  let server: Server | undefined;

  afterEach(() => {
    server?.close();
    server?.closeAllConnections();
  });

  async function serve(devSignIn: boolean) {
    server = createServer(async (request, response) => {
      const origin = `http://${request.headers.host}`;
      const path = request.url!;
      let answer = site[path]?.() ?? new Response('Not found', { status: 404 });
      if (path === '/api/auth/google/start') {
        answer = googleRedirect(`${origin}/api/auth/google/callback`);
      } else if (devSignIn && path === '/api/me?dev=Ana') {
        answer = Response.json({ name: 'Ana' });
      } else if (devSignIn && path === '/api/auth/config') {
        answer = Response.json({ dev: true, google: true });
      }
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      response.end(await answer.text());
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  async function check(url: string, version: string) {
    let time = 0;
    const results = await smoke(url, {
      version,
      now: () => time,
      sleep: async (ms) => {
        time += ms;
      },
    });
    return results.filter((result) => result.error !== null).map(line);
  }

  const DEV_PLAYER = [
    'FAIL /api/me?dev=Ana gives 401: status 200, expected 401',
    'FAIL /api/auth/config says dev: false: the developer sign-in is open',
  ];

  it('fails only the two checks of the dev player', async () => {
    expect(await check(await serve(true), 'v1')).toEqual(DEV_PLAYER);
  });

  it('fails for a wrong version', async () => {
    expect(await check(await serve(true), 'v2')).toEqual([
      'FAIL /api/health is ok: version is v1, not v2',
      ...DEV_PLAYER,
    ]);
  });

  const script = fileURLToPath(new URL('smoke.mjs', import.meta.url));
  const cli = (args: string[], nodeArgs: string[] = []) =>
    promisify(execFile)(process.execPath, [...nodeArgs, script, ...args]);
  const LATE_CLOCK = 'data:text/javascript,let t=0;Date.now=()=>(t+=60000)';

  it('exits with 0 and names each check of a good site', async () => {
    const { stdout } = await cli([await serve(false), 'v1']);

    expect(stdout.trim().split('\n')).toHaveLength(9);
    expect(stdout).not.toContain('FAIL');
  });

  it('exits with 1 when a check fails', async () => {
    const run = cli([await serve(false), 'v2'], ['--import', LATE_CLOCK]);

    await expect(run).rejects.toMatchObject({
      code: 1,
      stdout: expect.stringContaining('FAIL /api/health is ok: version is v1, not v2'),
    });
  });

  it.each([
    ['without an address', []],
    ['for a text that is no address', ['fourfold']],
    ['for an address without http', ['localhost:8787']],
    ['for an address of another kind', ['ftp://fourfold.example']],
  ])('exits with 2 %s', async (_case, args) => {
    await expect(cli(args)).rejects.toMatchObject({
      code: 2,
      stderr: 'Usage: node scripts/smoke.mjs <url> [version]\n',
    });
  });
});
