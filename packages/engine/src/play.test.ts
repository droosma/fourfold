import { describe, expect, it } from 'vitest';
import { applyAction } from './index';
import type { Card, GameState, PlacedTree, PlayAction, PlayError } from './index';
import { frostCards, gameWith, guests, ids, trees } from './test-support';

const treeOf = (kind: string) => trees.find((card) => card.kind === kind)!;
const guestsOf = (kind: string) =>
  guests.filter((card) => card.halves.some((half) => half.kind === kind));

const hornbeam = treeOf('hornbeam');
const pine = treeOf('pine');
const [elk, otherElk] = guestsOf('elk') as [Card, Card];
const spare = guests.slice(20, 24);
const host: PlacedTree = { cardId: 'host', kind: 'aspen', guests: {} };

const move = (card: Card, as: PlayAction['as'], pay: readonly Card[] = []): PlayAction => ({
  type: 'play',
  cardId: card.id,
  as,
  pay: ids(pay),
});
const asTree = { type: 'tree' } as const;
const asBare = { type: 'bare' } as const;
const asElk = { type: 'guest', half: 0, treeId: 'host' } as const;

function apply(state: GameState, action: PlayAction) {
  const result = applyAction(state, state.current, action);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

const start = (hand: Card[], forest: PlacedTree[] = [host], changes: Partial<GameState> = {}) =>
  gameWith(changes, { 0: { hand, forest } });

describe('play', () => {
  it('plays a tree, pays for it and turns up the top card', () => {
    const before = start([hornbeam, ...spare], []);
    const paid = spare.slice(0, 3);
    const { state, events } = apply(before, move(hornbeam, asTree, paid));

    expect(state.players[0].forest).toEqual([
      { cardId: hornbeam.id, kind: 'hornbeam', guests: {} },
    ]);
    expect(ids(state.players[0].hand)).toEqual([spare[3]!.id]);
    expect(ids(state.floor)).toEqual(ids([...before.floor, ...paid, guests[0]!]));
    expect(ids(state.pile)).toEqual(ids(guests.slice(1, 10)));
    expect(state).toMatchObject({ current: 1, turn: 2, step: 'act' });
    expect(events).toEqual([
      { type: 'played', player: 0, cardId: hornbeam.id, as: asTree, paid: ids(paid) },
      { type: 'turnedUp', card: guests[0] },
      { type: 'turnEnded', player: 0, next: 1 },
    ]);
  });

  it('puts a guest on the side of its half without turning a card up', () => {
    const before = start([elk, ...spare]);
    const paid = spare.slice(0, 3);
    const { state } = apply(before, move(elk, asElk, paid));

    expect(state.players[0].forest).toEqual([
      { ...host, guests: { left: { cardId: elk.id, kind: 'elk' } } },
    ]);
    expect(ids(state.floor)).toEqual(ids([...before.floor, ...paid]));
    expect(state.pile).toEqual(before.pile);
  });

  it('plays the second half of a guest card at its own side and price', () => {
    const card = guests.find((guest) => guest.id === 'guests-elk-bison')!;
    const before = start([card, ...spare]);
    const paid = spare.slice(0, 2);
    const { state } = apply(before, move(card, { ...asElk, half: 1 }, paid));

    expect(state.players[0].forest).toEqual([
      { ...host, guests: { right: { cardId: card.id, kind: 'bison' } } },
    ]);
    expect(ids(state.players[0].hand)).toEqual(ids(spare.slice(2)));
  });

  it.each([pine, elk])('plays $id as a free bare tree', (card) => {
    const before = start([card, ...spare], []);
    const { state, events } = apply(before, move(card, asBare));

    expect(state.players[0].forest).toEqual([{ cardId: 'bare-0-0', kind: 'bare', guests: {} }]);
    expect(state.players[0].hand).toEqual(spare);
    expect(state.floor).toEqual(before.floor);
    expect(state.pile).toEqual(before.pile);
    expect(events.map((event) => event.type)).toEqual(['played', 'turnEnded']);
  });

  it('ends the chance to swap the hand', () => {
    const before = gameWith({}, { 0: { hand: [elk], canSwap: true } });
    expect(apply(before, move(elk, asBare)).state.players[0].canSwap).toBe(false);
  });

  it('empties a floor of 10 cards at the end', () => {
    const bison = guests.find((card) => card.halves[0].kind === 'bison')!;
    const before = start([bison, ...spare], [host], { floor: trees.slice(0, 8) });
    const { state, events } = apply(before, move(bison, asElk, spare.slice(0, 2)));

    expect(state.floor).toEqual([]);
    expect(events.slice(1)).toEqual([
      { type: 'floorCleared', count: 10 },
      { type: 'turnEnded', player: 0, next: 1 },
    ]);
  });

  it('empties a floor with more than 10 cards', () => {
    const before = start([elk, ...spare], [host], { floor: trees.slice(0, 8) });
    const { state, events } = apply(before, move(elk, asElk, spare.slice(0, 3)));

    expect(state.floor).toEqual([]);
    expect(events).toContainEqual({ type: 'floorCleared', count: 11 });
  });

  it('counts the turned card for the floor limit', () => {
    const before = start([pine, ...spare], [], { floor: trees.slice(6, 14) });
    const { state, events } = apply(before, move(pine, asTree, spare.slice(0, 1)));

    expect(state.floor).toEqual([]);
    expect(events).toContainEqual({ type: 'floorCleared', count: 10 });
  });

  it('keeps a floor of 9 cards', () => {
    const before = start([elk, ...spare], [host], { floor: trees.slice(0, 6) });
    const { state } = apply(before, move(elk, asElk, spare.slice(0, 3)));
    expect(state.floor).toHaveLength(9);
  });

  it('ends the game at a third frost card, with the played tree counted', () => {
    const before = start([hornbeam, ...spare], [], {
      frost: 2,
      pile: [frostCards[0]!, guests[0]!],
      floor: trees.slice(0, 8),
    });
    const { state, events } = apply(before, move(hornbeam, asTree, spare.slice(0, 3)));

    expect(state.result).toEqual({ scores: [7, 0], winners: [0], reason: 'completed' });
    expect(state.floor).toHaveLength(11);
    expect(state.current).toBe(0);
    expect(events.map((event) => event.type)).toEqual(['played', 'frost', 'gameEnded']);
  });

  const taken: PlacedTree = { ...host, guests: { left: { cardId: otherElk.id, kind: 'elk' } } };
  const three = spare.slice(0, 3);

  it.each<[string, PlayAction, PlayError]>([
    ['a card that is not in the hand', move(otherElk, asBare), 'unknown-card'],
    ['a tree card as a guest', move(pine, asElk), 'wrong-card-type'],
    ['a guest card as a tree', move(elk, asTree, three), 'wrong-card-type'],
    ['a guest on an unknown tree', move(elk, { ...asElk, treeId: 'none' }, three), 'unknown-tree'],
    ['a second guest on one side', move(elk, asElk, three), 'side-taken'],
    ['too few cards', move(hornbeam, asTree, spare.slice(0, 2)), 'wrong-payment'],
    ['too many cards', move(hornbeam, asTree, spare), 'wrong-payment'],
    ['a payment for a bare tree', move(pine, asBare, spare.slice(0, 1)), 'wrong-payment'],
    ['the played card as payment', move(pine, asTree, [pine]), 'wrong-payment'],
    ['one card twice', move(hornbeam, asTree, [spare[0]!, spare[0]!, spare[1]!]), 'wrong-payment'],
    ['a card from outside the hand', move(pine, asTree, [guests[0]!]), 'wrong-payment'],
  ])('refuses %s', (_name, action, error) => {
    const state = start([pine, hornbeam, elk, ...spare], [taken]);
    const before = structuredClone(state);
    expect(applyAction(state, 0, action)).toEqual({ ok: false, error });
    expect(state).toEqual(before);
  });
});
