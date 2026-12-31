import type { Action } from '@fourfold/engine';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { parseClientMessage } from './index';
import type { ClientMessage } from './index';

const parseJson = (message: unknown) => parseClientMessage(JSON.stringify(message));

const bad = { ok: false, error: 'bad-message' };

const play = { type: 'play', cardId: 'tree-pine-1', as: { type: 'tree' }, pay: ['tree-yew-1'] };
const guest = { type: 'guest', half: 1, treeId: 'bare-0-0' };
const cards = (count: number) => Array.from({ length: count }, (_, i) => `tree-pine-${i}`);
const act = (action: unknown) => ({ type: 'act', action });

describe('parseClientMessage', () => {
  it.each([
    { type: 'join' },
    { type: 'resign' },
    { type: 'claimTimeout' },
    { type: 'visibility', hidden: true },
    act({ type: 'swapHand' }),
    act({ type: 'draw', source: 'pile' }),
    act({ type: 'draw', source: 'floor', cardId: 'tree-pine-1' }),
    act(play),
    act({ ...play, as: { type: 'bare' }, pay: [] }),
    act({ ...play, as: guest }),
    act({ ...play, skip: ['effect', 'lasting', 'bonus'] }),
    act({ ...play, pay: cards(9) }),
  ])('parses %j', (message) => {
    expect(parseJson(message)).toEqual({ ok: true, value: message });
  });

  it.each([
    ['more than 9 payment cards', act({ ...play, pay: cards(10) })],
    ['an unknown message type', { type: 'fly' }],
    ['an unknown action type', act({ type: 'fly' })],
    ['an unknown way to play', act({ ...play, as: { type: 'roof' } })],
    ['a half of 2', act({ ...play, as: { ...guest, half: 2 } })],
    ['an unknown key in a message', { type: 'join', seat: 1 }],
    ['an unknown key in an action', act({ ...play, free: true })],
    ['an unknown key in the way to play', act({ ...play, as: { type: 'tree', half: 0 } })],
    ['a card id for a draw from the pile', act({ type: 'draw', source: 'pile', cardId: 'a' })],
    ['a draw from the floor without a card', act({ type: 'draw', source: 'floor' })],
    ['an unknown part to skip', act({ ...play, skip: ['price'] })],
    ['a number as card id', act({ ...play, cardId: 1 })],
    ['a very long card id', act({ ...play, cardId: 'a'.repeat(65) })],
    ['an action without act', play],
    ['a visibility without hidden', { type: 'visibility' }],
    ['null', null],
    ['a list', []],
  ])('refuses %s', (_case, message) => {
    expect(parseJson(message)).toEqual(bad);
  });

  it('refuses text that is not JSON', () => {
    expect(parseClientMessage('{oops}')).toEqual({ ok: false, error: 'bad-json' });
  });
});

describe('ClientMessage types', () => {
  it('carries the engine Action', () => {
    type Act = Extract<ClientMessage, { type: 'act' }>;
    expectTypeOf<Act['action']>().toEqualTypeOf<Action>();
  });
});
