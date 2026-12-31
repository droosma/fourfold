import { describe, expect, it } from 'vitest';

import page from '../../public/privacy.html?raw';

const migrations = import.meta.glob<string>('../../../server/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const SENTENCE_OF_TABLE: Record<string, string> = {
  players: 'A random id that Fourfold gives you.',
  identities: 'The id that Google gives for your account.',
  sessions: 'Your sessions, one for each sign-in',
  open_games: 'A list of your open games',
};

const parsed = new DOMParser().parseFromString(page, 'text/html');
const text = parsed.body.textContent!.replace(/\s+/g, ' ');

describe('privacy.html', () => {
  it('has a sentence for every table of the migrations', () => {
    const tables = Object.values(migrations).flatMap((sql) =>
      [...sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)/gi)].map(([, name]) => name!),
    );

    expect(tables.sort()).toEqual(Object.keys(SENTENCE_OF_TABLE).sort());
    for (const sentence of Object.values(SENTENCE_OF_TABLE)) {
      expect(text).toContain(sentence);
    }
  });

  it('has no script or inline style, which the policy does not allow', () => {
    expect(parsed.querySelectorAll('script, style, [style]')).toHaveLength(0);
  });
});
