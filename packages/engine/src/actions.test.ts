import { describe, expect, it } from 'vitest';
import { applyAction, newGame } from './index';
import type { Action, ActionError, GameState, PlayerIndex } from './index';
import { frostCards, gameWith, guests, ids, trees } from './test-support';

const fromPile: Action = { type: 'draw', source: 'pile' };
const fromFloor = (index: number): Action => ({
  type: 'draw',
  source: 'floor',
  cardId: trees[index]!.id,
});
const swap: Action = { type: 'swapHand' };
const play: Action = { type: 'play', cardId: 'none', as: { type: 'bare' }, pay: [] };
const frost = frostCards[0]!;

function apply(state: GameState, action: Action, player: PlayerIndex = state.current) {
  const result = applyAction(state, player, action);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

function errorOf(state: GameState, action: Action, player: PlayerIndex = state.current) {
  const result = applyAction(state, player, action);
  return result.ok ? null : result.error;
}

describe('draw', () => {
  it.each([
    {
      name: 'two from the pile',
      actions: [fromPile, fromPile],
      drawn: [guests[0]!, guests[1]!],
      pile: guests.slice(2, 10),
      floor: trees.slice(0, 4),
    },
    {
      name: 'two from the floor',
      actions: [fromFloor(2), fromFloor(0)],
      drawn: [trees[2]!, trees[0]!],
      pile: guests.slice(0, 10),
      floor: [trees[1]!, trees[3]!],
    },
    {
      name: 'one of each',
      actions: [fromFloor(1), fromPile],
      drawn: [trees[1]!, guests[0]!],
      pile: guests.slice(1, 10),
      floor: [trees[0]!, trees[2]!, trees[3]!],
    },
  ])('takes $name and ends the turn', ({ actions, drawn, pile, floor }) => {
    const start = gameWith();
    const first = apply(start, actions[0]!);
    expect(first.state).toMatchObject({ current: 0, turn: 1, step: 'second-draw' });

    const { state, events } = apply(first.state, actions[1]!);
    expect(state).toMatchObject({ current: 1, turn: 2, step: 'act' });
    expect(ids(state.players[0].hand)).toEqual(ids([...start.players[0].hand, ...drawn]));
    expect(state.players[1]).toEqual(start.players[1]);
    expect(ids(state.pile)).toEqual(ids(pile));
    expect(ids(state.floor)).toEqual(ids(floor));
    expect(events.at(-1)).toEqual({ type: 'turnEnded', player: 0, next: 1 });
  });

  it('tells which card was drawn and from where', () => {
    expect(apply(gameWith(), fromPile).events).toEqual([
      { type: 'drew', player: 0, source: 'pile', card: guests[0] },
    ]);
    expect(apply(gameWith(), fromFloor(3)).events).toEqual([
      { type: 'drew', player: 0, source: 'floor', card: trees[3] },
    ]);
  });

  it('lets the second player draw and passes the turn back', () => {
    const start = gameWith({ current: 1 });
    const { state } = apply(apply(start, fromPile).state, fromPile);
    expect(state.current).toBe(0);
    expect(state.players[1].hand).toHaveLength(9);
    expect(state.players[0]).toEqual(start.players[0]);
  });

  it.each([fromPile, fromFloor(0)])(
    'ends the turn after one draw with 9 cards in hand ($source)',
    (action) => {
      const { state, events } = apply(gameWith({}, { 0: { hand: guests.slice(20, 29) } }), action);
      expect(state.players[0].hand).toHaveLength(10);
      expect(state).toMatchObject({ current: 1, step: 'act' });
      expect(events.map((event) => event.type)).toEqual(['drew', 'turnEnded']);
    },
  );

  it.each([fromPile, fromFloor(0)])('refuses a draw with 10 cards in hand ($source)', (action) => {
    expect(errorOf(gameWith({}, { 0: { hand: guests.slice(20, 30) } }), action)).toBe('hand-full');
  });

  it('refuses a card that is not on the floor', () => {
    expect(errorOf(gameWith(), fromFloor(10))).toBe('unknown-card');
  });

  it('gives a card after a frost card on top', () => {
    const { state, events } = apply(gameWith({ pile: [frost, guests[0]!] }), fromPile);
    expect(state.frost).toBe(1);
    expect(state.players[0].hand.at(-1)).toEqual(guests[0]);
    expect(events.map((event) => event.type)).toEqual(['frost', 'drew']);
  });

  it('throws when there is no card to draw and the game has not ended', () => {
    expect(() => apply(gameWith({ pile: [] }), fromPile)).toThrow(
      'No card to draw and the game has not ended',
    );
  });

  it.each(['act', 'second-draw'] as const)(
    'ends the game at once at the third frost card (%s)',
    (step) => {
      const start = gameWith({ step, frost: 2, pile: [frost, guests[0]!] });
      const { state, events } = apply(start, fromPile);
      expect(state.result).toEqual({ scores: [0, 0], winners: [0, 1], reason: 'completed' });
      expect(state.current).toBe(0);
      expect(state.players).toEqual(start.players);
      expect(events.map((event) => event.type)).toEqual(['frost', 'gameEnded']);
    },
  );
});

describe('swapHand', () => {
  const start = () => gameWith({}, { 0: { canSwap: true } });

  it('replaces the hand from the pile and keeps the turn', () => {
    const before = start();
    const { state, events } = apply(before, swap);
    expect(ids(state.players[0].hand)).toEqual(ids(guests.slice(0, 6)));
    expect(ids(state.pile)).toEqual(ids(guests.slice(6, 10)));
    expect(state.floor).toEqual(before.floor);
    expect(state).toMatchObject({ current: 0, turn: 1, step: 'act' });
    expect(events).toEqual([{ type: 'handSwapped', player: 0 }]);
  });

  it('works only once', () => {
    expect(errorOf(apply(start(), swap).state, swap)).toBe('cannot-swap');
  });

  it('is refused with a tree in hand', () => {
    const state = newGame('forest', 0);
    expect(state.players[0].hand.map((card) => card.type)).toContain('tree');
    expect(errorOf(state, swap)).toBe('cannot-swap');
  });

  it('is refused after a draw, also in a later turn', () => {
    const first = apply(apply(start(), fromPile).state, fromPile).state;
    const back = apply(apply(first, fromPile).state, fromPile).state;
    expect(back.current).toBe(0);
    expect(errorOf(back, swap)).toBe('cannot-swap');
  });

  it('lays frost cards aside', () => {
    const state = gameWith(
      { pile: [frost, ...guests.slice(0, 3)] },
      { 0: { hand: guests.slice(20, 22), canSwap: true } },
    );
    const { state: next, events } = apply(state, swap);
    expect(ids(next.players[0].hand)).toEqual(ids(guests.slice(0, 2)));
    expect(events.map((event) => event.type)).toEqual(['handSwapped', 'frost']);
  });

  it('stops at the third frost card', () => {
    const state = gameWith(
      { frost: 2, pile: [guests[0]!, frost, guests[1]!] },
      { 0: { canSwap: true } },
    );
    const { state: next, events } = apply(state, swap);
    expect(ids(next.players[0].hand)).toEqual([guests[0]!.id]);
    expect(next.result).not.toBeNull();
    expect(events.map((event) => event.type)).toEqual(['handSwapped', 'frost', 'gameEnded']);
  });
});

describe('applyAction', () => {
  it.each<[string, Partial<GameState>, Action, PlayerIndex, ActionError]>([
    ['play in the second draw', { step: 'second-draw' }, play, 0, 'wrong-step'],
    ['swapHand in the second draw', { step: 'second-draw' }, swap, 0, 'wrong-step'],
    ['the other seat', {}, fromPile, 1, 'not-your-turn'],
    [
      'a draw after the end',
      { result: { scores: [0, 0], winners: [0, 1], reason: 'completed' } },
      fromPile,
      0,
      'game-over',
    ],
    [
      'a swap after the end',
      { result: { scores: [0, 0], winners: [0, 1], reason: 'completed' } },
      swap,
      1,
      'game-over',
    ],
  ])('refuses %s', (_name, changes, action, player, error) => {
    expect(errorOf(gameWith(changes, { 0: { canSwap: true } }), action, player)).toBe(error);
  });
});
