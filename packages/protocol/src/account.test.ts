import { describe, expect, it } from 'vitest';

import { Me, PatchMe, PlayerName } from './index';

const me = {
  id: 'p1',
  name: 'Robin',
  nameChosen: false,
  createdAt: 1_700_000_000_000,
  showOnline: true,
};

describe('PlayerName', () => {
  it.each([1, 20])('accepts a name of %i characters', (length) => {
    expect(PlayerName.parse('a'.repeat(length))).toBe('a'.repeat(length));
  });

  it.each([0, 21])('refuses a name of %i characters', (length) => {
    expect(PlayerName.safeParse('a'.repeat(length)).success).toBe(false);
  });

  it('takes off the spaces around a name', () => {
    expect(PlayerName.parse('  Robin  ')).toBe('Robin');
  });

  it('counts the length after the spaces are taken off', () => {
    expect(PlayerName.parse(` ${'a'.repeat(20)} `)).toBe('a'.repeat(20));
  });

  it('refuses a name of only spaces', () => {
    expect(PlayerName.safeParse('   ').success).toBe(false);
  });
});

describe('Me', () => {
  it('accepts a complete reply', () => {
    expect(Me.parse(me)).toEqual(me);
  });

  it.each(['id', 'name', 'nameChosen', 'createdAt', 'showOnline'] as const)(
    'refuses a reply without %s',
    (field) => {
      expect(Me.safeParse({ ...me, [field]: undefined }).success).toBe(false);
    },
  );
});

describe('PatchMe', () => {
  it('trims the new name', () => {
    expect(PatchMe.parse({ name: ' Robin ' })).toEqual({ name: 'Robin' });
  });

  it('takes the switch for who is online', () => {
    expect(PatchMe.parse({ showOnline: false })).toEqual({ showOnline: false });
  });

  it('refuses the name and the switch in one body', () => {
    expect(PatchMe.safeParse({ name: 'Robin', showOnline: false }).success).toBe(false);
  });

  it('refuses a bad name', () => {
    expect(PatchMe.safeParse({ name: ' ' }).success).toBe(false);
  });

  it('refuses a field that cannot be changed', () => {
    expect(PatchMe.safeParse({ name: 'Robin', id: 'p2' }).success).toBe(false);
  });
});
