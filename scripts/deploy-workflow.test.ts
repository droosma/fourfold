import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const workflow = readFileSync(join(root, '.github/workflows/deploy.yml'), 'utf8');

function script(name: string): string {
  const steps = workflow.split(/^ {6}- /m).slice(1);
  const step = steps.find((text) => text.startsWith(`name: ${name}\n`));
  const run = /^ {8}run: (\|\n(?: {10}.*\n|\n)+|.+\n)/m.exec(step ?? '')?.[1];
  if (!run) {
    throw new Error(`no step with a script: ${name}`);
  }
  return run.replace(/^\|\n/, '').replace(/^ {10}/gm, '');
}

const WRANGLER = `#!/usr/bin/env bash
echo "$1 $2 $3" >> "$CALLS"
case "$1 $2" in
  'd1 list')
    if [ -f "$DATABASE" ]; then echo '[{"name":"fourfold","uuid":"the-id"}]'; else echo '[]'; fi ;;
  'd1 create') [ -n "\${CREATE_LOST-}" ] || touch "$DATABASE" ;;
  'd1 migrations') exit "\${MIGRATION_EXIT:-0}" ;;
  deploy*)
    cp "\${@: -1}" "$SEEN_SECRETS"
    [ "\${DEPLOY_EXIT:-0}" = 0 ] || exit "$DEPLOY_EXIT"
    echo '{"type":"wrangler-session"}' > "$WRANGLER_OUTPUT_FILE_PATH"
    echo '{"type":"deploy","version_id":"'"\${VERSION_ID-the-version}"'","targets":["'"\${TARGET-https://fourfold.example.workers.dev}"'"]}' >> "$WRANGLER_OUTPUT_FILE_PATH" ;;
esac
`;

const GH = `#!/usr/bin/env bash
echo "$*" >> "$CALLS"
[ "\${GH_EXIT:-0}" = 0 ] || exit "$GH_EXIT"
echo "$CI_RUNS"
`;

const SECRETS = {
  CLOUDFLARE_API_TOKEN: 'token-value',
  CLOUDFLARE_ACCOUNT_ID: 'account-value',
  GOOGLE_CLIENT_ID: 'client-value',
  GOOGLE_CLIENT_SECRET: 'secret "$value"',
};

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'deploy-'));
  for (const file of ['apps/server/wrangler.toml', 'apps/server/scripts/deploy-config.mjs']) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(join(root, file), join(dir, file));
  }
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin/wrangler'), WRANGLER);
  chmodSync(join(dir, 'bin/wrangler'), 0o755);
  writeFileSync(join(dir, 'bin/gh'), GH);
  chmodSync(join(dir, 'bin/gh'), 0o755);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function runSteps(names: string[], env: Record<string, string> = {}) {
  let output = '';
  for (const name of names) {
    const run = spawnSync('bash', ['-eo', 'pipefail', '-c', script(name)], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: [join(dir, 'bin'), dirname(process.execPath), process.env.PATH].join(':'),
        RUNNER_TEMP: dir,
        GITHUB_OUTPUT: join(dir, 'output'),
        CALLS: join(dir, 'calls'),
        DATABASE: join(dir, 'database'),
        SEEN_SECRETS: join(dir, 'seen-secrets'),
        ...SECRETS,
        ...env,
      },
    });
    output += run.stdout + run.stderr;
    if (run.status !== 0) {
      return { status: run.status, output };
    }
  }
  return { status: 0, output };
}

const read = (file: string) => readFileSync(join(dir, file), 'utf8');
const calls = () => read('calls').trim().split('\n');

const DEPLOY_STEPS = ['Write the deploy configuration', 'Apply the database migrations', 'Deploy'];

describe('the Deploy workflow', () => {
  it('has no trigger other than workflow_dispatch', () => {
    expect(workflow).toMatch(/^on: workflow_dispatch$/m);
  });

  it('pins every action to a full commit SHA', () => {
    const actions = workflow.split('\n').filter((line) => /\buses:/.test(line));

    expect(actions.length).toBeGreaterThan(0);
    for (const line of actions) {
      expect(line).toMatch(/uses: [\w./-]+@[0-9a-f]{40} # v[\d.]+$/);
    }
  });

  it('gives the token of the run only read access', () => {
    expect(workflow).toMatch(/^permissions:\n {2}actions: read\n {2}contents: read\n(?! )/m);
    expect(workflow.match(/permissions:/g)).toHaveLength(1);
  });

  it('puts no secret in a run line', () => {
    const names = [...workflow.matchAll(/^ {6}- name: (.+)$/gm)].map(([, name]) => name!);

    for (const name of names) {
      expect(script(name)).not.toContain('${{');
    }
    expect(workflow).not.toMatch(/run: .*\$\{\{/);
  });

  it('runs all checks before it touches Cloudflare', () => {
    const at = (text: string) => workflow.indexOf(text);
    const checks = ['run lint', 'run typecheck', 'test', 'run build'].map((check) =>
      at(`- run: npm ${check}\n`),
    );

    expect(checks.every((index) => index > 0)).toBe(true);
    expect(Math.max(...checks)).toBeLessThan(at('name: Write the deploy configuration'));
  });

  it('runs only from main, with the secrets of production', () => {
    expect(workflow).toMatch(/^ {4}if: github\.ref == 'refs\/heads\/main'$/m);
    expect(workflow).toMatch(/^ {4}environment: production$/m);
  });

  it('uses a secret only as the environment variable of the same name', () => {
    const uses = workflow.split('\n').filter((line) => /secrets\.[A-Z]/.test(line));

    expect(uses.length).toBeGreaterThan(0);
    for (const line of uses) {
      expect(line).toMatch(/^ {10}(\w+): \$\{\{ secrets\.\1 \}\}$/);
    }
  });

  it('names each missing secret', () => {
    const run = runSteps(['Check the secrets'], {
      CLOUDFLARE_ACCOUNT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
    });

    expect(run.status).toBe(1);
    expect(run.output).toContain('CLOUDFLARE_ACCOUNT_ID is missing');
    expect(run.output).toContain('GOOGLE_CLIENT_SECRET is missing');
    expect(run.output).not.toContain('CLOUDFLARE_API_TOKEN is missing');
  });

  const CI = 'Check the CI run of this commit';
  const ci = (runs: object[], env: Record<string, string> = {}) =>
    runSteps([CI], {
      GITHUB_REPOSITORY: 'owner/fourfold',
      GITHUB_SHA: 'the-sha',
      CI_RUNS: JSON.stringify({ workflow_runs: runs }),
      ...env,
    });

  it('goes on when the CI run of this commit on main succeeded', () => {
    const run = ci([{ conclusion: 'success' }]);

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual([
      'api repos/owner/fourfold/actions/workflows/ci.yml/runs?head_sha=the-sha&branch=main&event=push',
    ]);
  });

  it.each<[string, object[]]>([
    ['failed', [{ conclusion: 'failure' }]],
    ['was cancelled', [{ conclusion: 'cancelled' }]],
    ['still runs', [{ conclusion: null }]],
    ['does not exist', []],
  ])('stops when the CI run %s', (_case, runs) => {
    const run = ci(runs);

    expect(run.status).toBe(1);
    expect(run.output).toContain('The CI run of this commit on main did not succeed');
  });

  it('stops when GitHub gives no answer about the CI run', () => {
    const run = ci([{ conclusion: 'success' }], { GH_EXIT: '1' });

    expect(run.status).toBe(1);
  });

  it('checks the CI run before it touches Cloudflare', () => {
    const at = (text: string) => workflow.indexOf(text);

    expect(at(`name: ${CI}`)).toBeGreaterThan(0);
    expect(at(`name: ${CI}`)).toBeLessThan(at('name: Write the deploy configuration'));
  });

  it('deploys to the database that exists', () => {
    writeFileSync(join(dir, 'database'), '');

    const run = runSteps(['Check the secrets', ...DEPLOY_STEPS]);

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['d1 list --json', 'd1 migrations apply', 'deploy -c apps/server/wrangler.deploy.toml']); // prettier-ignore
    expect(read('apps/server/wrangler.deploy.toml')).toContain('database_id = "the-id"');
    expect(read('output')).toBe('url=https://fourfold.example.workers.dev\nversion=the-version\n');
    expect(JSON.parse(read('seen-secrets'))).toEqual({
      GOOGLE_CLIENT_ID: SECRETS.GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET: SECRETS.GOOGLE_CLIENT_SECRET,
    });
    expect(existsSync(join(dir, 'secrets.json'))).toBe(false);
    for (const value of Object.values(SECRETS)) {
      expect(run.output).not.toContain(value);
    }
  });

  it('passes the keys of notifications on when they exist', () => {
    const run = runSteps(DEPLOY_STEPS, {
      VAPID_PUBLIC_KEY: 'public-value',
      VAPID_PRIVATE_KEY: 'private-value',
    });

    expect(run.status, run.output).toBe(0);
    expect(read('apps/server/wrangler.deploy.toml')).toContain('VAPID_PUBLIC_KEY = "public-value"');
    expect(read('apps/server/wrangler.deploy.toml')).not.toContain('private-value');
    expect(JSON.parse(read('seen-secrets'))).toMatchObject({ VAPID_PRIVATE_KEY: 'private-value' });
    expect(run.output).not.toContain('private-value');
    expect(existsSync(join(dir, 'secrets.json'))).toBe(false);
  });

  it('takes the public key from a variable and the private key from a secret', () => {
    expect(workflow).toContain('VAPID_PUBLIC_KEY: ${{ vars.VAPID_PUBLIC_KEY }}\n');
    expect(workflow).toContain('VAPID_PRIVATE_KEY: ${{ secrets.VAPID_PRIVATE_KEY }}\n');
  });

  it('creates the database when it does not exist', () => {
    const run = runSteps(DEPLOY_STEPS);

    expect(run.status, run.output).toBe(0);
    expect(calls().slice(0, 3)).toEqual(['d1 list --json', 'd1 create fourfold', 'd1 list --json']); // prettier-ignore
    expect(read('apps/server/wrangler.deploy.toml')).toContain('database_id = "the-id"');
  });

  it('stops when the new database is not in the list', () => {
    const run = runSteps(DEPLOY_STEPS, { CREATE_LOST: 'yes' });

    expect(run.status).toBe(1);
    expect(run.output).toContain("'fourfold' is not in the list after its creation");
    expect(calls()).toEqual(['d1 list --json', 'd1 create fourfold', 'd1 list --json']);
  });

  it('does not deploy when a migration fails', () => {
    const run = runSteps(DEPLOY_STEPS, { MIGRATION_EXIT: '1' });

    expect(run.status).toBe(1);
    expect(calls().at(-1)).toBe('d1 migrations apply');
  });

  it('fails the deploy step when wrangler gives no version id', () => {
    const run = runSteps(DEPLOY_STEPS, { VERSION_ID: '' });

    expect(run.status).toBe(1);
    expect(run.output).toContain('The deploy gave no version id');
  });

  it.each(['', 'http://fourfold.example.workers.dev'])(
    'fails the deploy step when the address is %j',
    (target) => {
      const run = runSteps(DEPLOY_STEPS, { TARGET: target });

      expect(run.status).toBe(1);
      expect(run.output).toContain('The deploy gave no address');
    },
  );

  it('gives the deployed version id to the smoke test', () => {
    expect(workflow).toMatch(/^ {10}SITE_VERSION: \$\{\{ steps\.deploy\.outputs\.version \}\}$/m);
    mkdirSync(join(dir, 'scripts'));
    writeFileSync(
      join(dir, 'scripts/smoke.mjs'),
      'process.stdout.write(JSON.stringify(process.argv.slice(2)));',
    );

    const run = runSteps(['Check the site'], { SITE_URL: 'the-url', SITE_VERSION: 'the-version' });

    expect(run.status, run.output).toBe(0);
    expect(JSON.parse(run.output)).toEqual(['the-url', 'the-version']);
  });

  it('deletes the secrets file when the deploy fails', () => {
    const run = runSteps(DEPLOY_STEPS, { DEPLOY_EXIT: '1' });

    expect(run.status).toBe(1);
    expect(existsSync(join(dir, 'seen-secrets'))).toBe(true);
    expect(existsSync(join(dir, 'secrets.json'))).toBe(false);
  });
});
