import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('./vapid-keys.mjs', import.meta.url));
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
});

function run() {
  const cwd = mkdtempSync(join(tmpdir(), 'vapid-'));
  folders.push(cwd);
  const { stdout, status } = spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
  expect(status).toBe(0);
  const printed = /^VAPID_PUBLIC_KEY=([\w-]+)\nVAPID_PRIVATE_KEY=([\w-]+)\n$/.exec(stdout);
  return { publicKey: printed![1]!, privateKey: printed![2]!, files: readdirSync(cwd) };
}

describe('vapid-keys', () => {
  it('prints a matching P-256 pair and writes no file', () => {
    const { publicKey, privateKey, files } = run();
    const point = Buffer.from(publicKey, 'base64url');
    const jwk = {
      kty: 'EC',
      crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
      d: privateKey,
    };

    const derived = createPublicKey(createPrivateKey({ key: jwk, format: 'jwk' }));

    expect(point).toHaveLength(65);
    expect(derived.export({ format: 'jwk' })).toMatchObject({ x: jwk.x, y: jwk.y });
    expect(files).toEqual([]);
  });

  it('prints another pair each time', () => {
    expect(run().privateKey).not.toBe(run().privateKey);
  });
});
