import { describe, expect, it } from 'vitest';
import { applyEffects } from './effects';
import type { PlayedCard } from './effects';
import { applyAction, colorsOf } from './index';
import type { Card, Color, GameState, GuestKind, PlacedTree, TreeKind } from './index';
import { frostCards, gameWith, guests, ids, trees } from './test-support';

const treeOf = (kind: TreeKind) => trees.find((card) => card.kind === kind)!;
const halfOf = (kind: GuestKind) => {
  const card = guests.find((held) => held.halves.some((half) => half.kind === kind))!;
  return { card, half: card.halves[0].kind === kind ? (0 as const) : (1 as const) };
};

const asTree = (kind: TreeKind): PlayedCard => ({ card: treeOf(kind), as: { type: 'tree' } });
const asGuest = (kind: GuestKind): PlayedCard => {
  const { card, half } = halfOf(kind);
  return { card, as: { type: 'guest', half, treeId: 'host' } };
};
const colorOf = (kind: GuestKind): Color => {
  const { card, half } = halfOf(kind);
  return card.halves[half].color;
};

const matching = (color: Color, half: 0 | 1 = 0) =>
  guests.slice(40).filter((card) => card.halves[half].color === color);
const other = (color: Color) => guests.slice(40).find((card) => !colorsOf(card).includes(color))!;

const morels = (...cardIds: string[]): PlacedTree[] =>
  cardIds.map((cardId) => ({
    cardId: `tree-under-${cardId}`,
    kind: 'aspen',
    guests: { below: { cardId, kind: 'morel' } },
  }));

const hand = (size: number) => guests.slice(20, 20 + size);

const start = (
  forest: PlacedTree[] = [],
  changes: Partial<GameState> = {},
  cards: Card[] = hand(2),
) => gameWith(changes, { 0: { hand: cards, forest } });

const gainsOf = (result: ReturnType<typeof applyEffects>) =>
  result.events.flatMap((event) =>
    event.type === 'gained' && Array.isArray(event.cards)
      ? [[event.reason, event.cards.length]]
      : [],
  );

describe('applyEffects', () => {
  it('gives the card of an alder', () => {
    const before = start();
    const result = applyEffects(before, 0, asTree('alder'), [], []);

    expect(ids(result.state.players[0].hand)).toEqual(ids([...hand(2), guests[0]!]));
    expect(ids(result.state.pile)).toEqual(ids(guests.slice(1, 10)));
    expect(result.events).toEqual([
      { type: 'gained', player: 0, reason: 'effect', cards: [guests[0]] },
    ]);
    expect(result.anotherTurn).toBe(false);
  });

  it('gives a card and another turn for a weasel with a matching payment', () => {
    const paid = matching(colorOf('weasel')).slice(0, 1);
    const result = applyEffects(start(), 0, asGuest('weasel'), paid, []);

    expect(gainsOf(result)).toEqual([['effect', 1]]);
    expect(result.events.at(-1)).toEqual({ type: 'anotherTurn', player: 0 });
    expect(result.anotherTurn).toBe(true);
  });

  it('gives a weasel no other turn with another color', () => {
    const paid = [other(colorOf('weasel'))];
    const result = applyEffects(start(), 0, asGuest('weasel'), paid, []);

    expect(gainsOf(result)).toEqual([['effect', 1]]);
    expect(result.anotherTurn).toBe(false);
  });

  it.each([
    { name: '2 matching cards', paid: matching('rowan').slice(0, 2), gains: [['bonus', 2]] },
    {
      name: 'a match on the other half',
      paid: [matching('rowan', 0)[0]!, matching('rowan', 1)[0]!],
      gains: [['bonus', 2]],
    },
    {
      name: '1 matching and 1 other card',
      paid: [matching('rowan')[0]!, other('rowan')],
      gains: [],
    },
  ])('pays the bonus of a rowan for $name', ({ paid, gains }) => {
    expect(gainsOf(applyEffects(start(), 0, asTree('rowan'), paid, []))).toEqual(gains);
  });

  it.each([
    { name: '2 morels and a hornbeam', played: asTree('hornbeam'), own: false, gains: 2 },
    { name: 'an alder, with its own card only', played: asTree('alder'), own: false, gains: 0 },
    { name: 'a first morel', played: asGuest('morel'), own: true, gains: 0 },
  ])('counts the morels: $name', ({ played, own, gains }) => {
    const forest = own ? morels(played.card.id) : morels('first', 'second');
    const result = applyEffects(start(forest), 0, played, [], []);

    expect(gainsOf(result).filter(([reason]) => reason === 'lasting')).toEqual(
      gains ? [['lasting', gains]] : [],
    );
  });

  it('counts an earlier morel for a second morel', () => {
    const played = asGuest('morel');
    const result = applyEffects(start(morels('first', played.card.id)), 0, played, [], []);
    expect(gainsOf(result)).toEqual([['lasting', 1]]);
  });

  it('gives the effect, the lasting effect and the bonus in this order', () => {
    const paid = matching(colorOf('bison')).slice(0, 2);
    const bison = applyEffects(start(morels('first')), 0, asGuest('bison'), paid, []);
    expect(gainsOf(bison)).toEqual([
      ['lasting', 1],
      ['bonus', 2],
    ]);
  });

  it('gives a bare tree nothing', () => {
    const before = start(morels('first'));
    const played: PlayedCard = { card: treeOf('alder'), as: { type: 'bare' } };

    expect(applyEffects(before, 0, played, [], [])).toEqual({
      state: before,
      events: [],
      anotherTurn: false,
    });
  });

  it('stops at 10 cards in hand', () => {
    const before = start([], {}, hand(9));
    const result = applyEffects(before, 0, asTree('rowan'), matching('rowan').slice(0, 2), []);

    expect(result.state.players[0].hand).toHaveLength(10);
    expect(gainsOf(result)).toEqual([['bonus', 1]]);
    expect(result.state.pile).toHaveLength(9);
  });

  it.each([
    { skip: 'effect', kind: 'weasel', gains: [], anotherTurn: true },
    { skip: 'bonus', kind: 'weasel', gains: [['effect', 1]], anotherTurn: false },
    { skip: 'bonus', kind: 'bison', gains: [['lasting', 1]], anotherTurn: false },
    { skip: 'lasting', kind: 'bison', gains: [['bonus', 2]], anotherTurn: false },
  ] as const)('leaves out a skipped $skip of a $kind', ({ skip, kind, gains, anotherTurn }) => {
    const paid = matching(colorOf(kind)).slice(0, 1);
    const result = applyEffects(start(morels('first')), 0, asGuest(kind), paid, [skip]);

    expect(gainsOf(result)).toEqual(gains);
    expect(result.anotherTurn).toBe(anotherTurn);
  });

  it('ends the game at a third frost card in an effect, without a bonus', () => {
    const before = start([], { frost: 2, pile: [frostCards[0]!, guests[0]!] });
    const paid = matching(colorOf('weasel')).slice(0, 1);
    const result = applyEffects(before, 0, asGuest('weasel'), paid, []);

    expect(result.state.result).not.toBeNull();
    expect(result.anotherTurn).toBe(false);
    expect(result.events.map((event) => event.type)).toEqual(['frost', 'gameEnded']);
  });

  it('tells the gained cards before the end of the game', () => {
    const before = start([], { frost: 2, pile: [guests[0]!, frostCards[0]!] });
    const result = applyEffects(before, 0, asTree('rowan'), matching('rowan').slice(0, 2), []);

    expect(result.events.map((event) => event.type)).toEqual(['gained', 'frost', 'gameEnded']);
  });
});

describe('play with another turn', () => {
  const yew = treeOf('yew');
  const paid = matching('yew').slice(0, 2);
  const before = () =>
    start([], { floor: trees.slice(0, 7) }, [yew, ...paid, ...guests.slice(20, 22)]);
  const action = { type: 'play', cardId: yew.id, as: { type: 'tree' }, pay: ids(paid) } as const;

  it('clears the floor and gives the same player a full turn', () => {
    const result = applyAction(before(), 0, { ...action, pay: [...action.pay] });
    if (!result.ok) throw new Error(result.error);
    const { state, events } = result.value;

    expect(state).toMatchObject({ current: 0, turn: 2, step: 'act', floor: [] });
    expect(events.map((event) => event.type)).toEqual([
      'played',
      'turnedUp',
      'anotherTurn',
      'floorCleared',
      'turnEnded',
    ]);
    expect(events.at(-1)).toEqual({ type: 'turnEnded', player: 0, next: 0 });

    const draw = applyAction(state, 0, { type: 'draw', source: 'pile' });
    expect(draw.ok && draw.value.state).toMatchObject({ current: 0, step: 'second-draw' });
  });

  it('passes the turn when the bonus is skipped', () => {
    const result = applyAction(before(), 0, { ...action, pay: [...action.pay], skip: ['bonus'] });
    expect(result.ok && result.value.state.current).toBe(1);
  });
});
