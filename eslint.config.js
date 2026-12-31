import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    '**/dist',
    '**/node_modules',
    '**/apm_modules',
    '**/.wrangler',
    '**/wrangler.deploy.toml',
    '.agents',
    '.claude',
    '.factory',
    '.github/ISSUE_TEMPLATE',
    '**/*.md',
    'apm.yml',
    'apm.lock.yaml',
    'docs/design',
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
);
