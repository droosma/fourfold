import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { deployConfig } from './deploy-config.mjs';

const base = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');

describe('deployConfig', () => {
  const result = deployConfig(base, { databaseId: 'the-id' });

  it('keeps every line of wrangler.toml, so every binding and migration', () => {
    const lines = result.split('\n');
    let from = 0;
    for (const line of base.split('\n')) {
      const at = lines.indexOf(line, from);
      expect(at, line).toBeGreaterThanOrEqual(0);
      from = at + 1;
    }
  });

  it('puts the database id in the D1 table', () => {
    expect(result).toContain('[[d1_databases]]\ndatabase_id = "the-id"\nbinding = "DB"');
  });

  it('keeps Cloudflare from storing logs and traces, which can hold an IP address', () => {
    expect(result).toContain(
      [
        '[observability]',
        'enabled = false',
        '',
        '[observability.logs]',
        'enabled = false',
        'invocation_logs = false',
        '',
        '[observability.traces]',
        'enabled = false',
      ].join('\n'),
    );
  });

  it('adds the assets of the web app', () => {
    expect(result).toContain(
      [
        '[assets]',
        'directory = "../web/dist"',
        'not_found_handling = "404-page"',
        'run_worker_first = ["/api/*"]',
      ].join('\n'),
    );
  });

  it('adds the public variables only when both are set', () => {
    const both = deployConfig(base, {
      databaseId: 'the-id',
      vapidPublicKey: 'the-key',
      vapidContact: 'https://example.com',
    });
    const one = deployConfig(base, { databaseId: 'the-id', vapidPublicKey: 'the-key' });

    expect(both).toContain(
      '[vars]\nVAPID_PUBLIC_KEY = "the-key"\nVAPID_CONTACT = "https://example.com"',
    );
    expect(one).toBe(result);
    expect(result).not.toContain('[vars]');
  });

  it.each(['DEV_SIGN_IN', 'APP_ORIGIN'])('refuses a source with %s', (name) => {
    const withVar = `${base}\n[vars]\n${name} = "x"\n`;
    expect(() => deployConfig(withVar, { databaseId: 'the-id' })).toThrow('development variable');
  });
});

describe('deploy-config.mjs', () => {
  const folders: string[] = [];

  afterEach(() => {
    for (const folder of folders.splice(0)) {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  /** Runs a copy of the script, so it reads and writes only in a temporary folder. */
  function run(source: string, args: string[], databaseId = '', vars = {}) {
    const folder = mkdtempSync(join(tmpdir(), 'deploy-config-'));
    folders.push(folder);
    const script = join(folder, 'scripts', 'deploy-config.mjs');
    mkdirSync(join(folder, 'scripts'));
    copyFileSync(fileURLToPath(new URL('./deploy-config.mjs', import.meta.url)), script);
    writeFileSync(join(folder, 'wrangler.toml'), source);

    const { status, stderr } = spawnSync(process.execPath, [script, ...args], {
      env: { D1_DATABASE_ID: databaseId, ...vars },
      encoding: 'utf8',
    });

    const target = join(folder, 'wrangler.deploy.toml');
    const written = existsSync(target) ? readFileSync(target, 'utf8') : null;
    return { status, stderr, written };
  }

  it('writes the configuration with the id of D1_DATABASE_ID', () => {
    const { status, written } = run(base, [], 'the-id');

    expect(status).toBe(0);
    expect(written).toBe(deployConfig(base, { databaseId: 'the-id' }));
  });

  it('writes the public variables of VAPID_PUBLIC_KEY and VAPID_CONTACT', () => {
    const { status, written } = run(base, [], 'the-id', {
      VAPID_PUBLIC_KEY: 'the-key',
      VAPID_CONTACT: 'https://example.com',
    });

    expect(status).toBe(0);
    expect(written).toContain(
      '[vars]\nVAPID_PUBLIC_KEY = "the-key"\nVAPID_CONTACT = "https://example.com"',
    );
  });

  it('needs no id with --check', () => {
    const { status, written } = run(base, ['--check']);

    expect(status).toBe(0);
    expect(written).toContain('database_id = "00000000-0000-0000-0000-000000000000"');
  });

  it('exits 1 with a clear line without D1_DATABASE_ID and without --check', () => {
    const { status, stderr, written } = run(base, []);

    expect(status).toBe(1);
    expect(stderr).toBe(
      'D1_DATABASE_ID is not set. Set it to the id of the D1 database, or pass --check.\n',
    );
    expect(written).toBeNull();
  });

  it('fails and writes nothing for a source with DEV_SIGN_IN', () => {
    const { status, stderr, written } = run(`${base}\n[vars]\nDEV_SIGN_IN = "true"\n`, ['--check']);

    expect(status).not.toBe(0);
    expect(stderr).toContain('development variable');
    expect(written).toBeNull();
  });
});
