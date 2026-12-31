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
  games: 'The result of each finished game',
  game_players: 'For each of its two players',
  rematch_invites: 'A rematch request that waits for an answer',
  game_invites: 'An invite of a friend to a game',
  friendships: 'A friend request or a friendship',
  blocks: 'A player you blocked',
  searches: 'A search for an opponent that waits',
  friend_links: 'A friend link you made',
  friend_link_misses: 'Wrong friend link codes that you tried',
  push_subscriptions: 'Only if you turn on notifications',
};

const tablesOf = (sql: string) =>
  [...sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["'`[]?(\w+)/gi)].map(
    ([, name]) => name!,
  );

const parsed = new DOMParser().parseFromString(page, 'text/html');
const text = parsed.body.textContent!.replace(/\s+/g, ' ');

describe('privacy.html', () => {
  it('says what is kept of who is online', () => {
    expect(text).toContain('While you show it, also the time of the last sign');
    expect(text).toContain('never the time');
  });

  it('has a sentence for every table of the migrations', () => {
    const tables = Object.values(migrations).flatMap(tablesOf);

    expect(tables.sort()).toEqual(Object.keys(SENTENCE_OF_TABLE).sort());
    for (const sentence of Object.values(SENTENCE_OF_TABLE)) {
      expect(text).toContain(sentence);
    }
  });

  it.each([
    'CREATE TABLE games (id TEXT)',
    'create  table\n  if not  exists games (id TEXT)',
    'CREATE TABLE "games" (id TEXT)',
    'CREATE TABLE IF NOT EXISTS `games` (id TEXT)',
    'CREATE TABLE [games] (id TEXT)',
  ])('finds the table of %j', (sql) => {
    expect(tablesOf(sql)).toEqual(['games']);
  });

  it('has no script or inline style, which the policy does not allow', () => {
    expect(parsed.querySelectorAll('script, style, [style]')).toHaveLength(0);
  });
});
