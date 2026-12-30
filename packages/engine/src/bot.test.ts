import { describe, expect, it } from 'vitest';
import { applyAction, chooseAction, createDeck, viewFor } from './index';
import type { Action, BotLevel, Card, GameState, PlacedTree, PlayerState } from './index';
import { deepFreeze, gameWith, guests } from './test-support';

const LEVELS: readonly BotLevel[] = ['easy', 'normal', 'hard'];
const deck = createDeck().cards;

function card(id: string): Card {
  const found = deck.find((one) => one.id === id);
  if (!found) throw new Error(`No card ${id}`);
  return found;
}

const tree = (cardId: string, kind: PlacedTree['kind']): PlacedTree => ({
  cardId,
  kind,
  guests: {},
});

function choose(
  level: BotLevel,
  mine: Partial<PlayerState>,
  changes: Partial<GameState> = {},
): { action: Action; state: GameState } {
  const state = gameWith(changes, { 0: { canSwap: false, ...mine } });
  return { action: chooseAction(deepFreeze(viewFor(state, 0)), level, 'seed'), state };
}

describe.each(LEVELS)('%s bot', (level) => {
  it('swaps a hand without a tree', () => {
    const { action } = choose(level, { canSwap: true });
    expect(action).toEqual({ type: 'swapHand' });
  });

  it('draws the second card', () => {
    const { action } = choose(level, {}, { step: 'second-draw' });
    expect(action.type).toBe('draw');
  });

  it('plays with 10 cards in hand', () => {
    const { action, state } = choose(level, { hand: guests.slice(0, 10) });
    expect(action.type).toBe('play');
    expect(applyAction(state, 0, action).ok).toBe(true);
  });

  it('draws with an empty hand', () => {
    const { action } = choose(level, { hand: [] });
    expect(action.type).toBe('draw');
  });

  it('gives the same action for the same input', () => {
    const state = gameWith({}, { 0: { canSwap: false, forest: [tree('t', 'alder')] } });
    const view = deepFreeze(viewFor(state, 0));
    expect(chooseAction(view, level, 'seed')).toEqual(chooseAction(view, level, 'seed'));
  });
});

describe('normal bot', () => {
  const forest = [tree('a', 'aspen')];
  const elk = card('guests-elk-bison');

  it('draws when no play is worth enough', () => {
    const { action } = choose('normal', {
      hand: [card('guests-siskin-newt')],
      forest: [tree('a', 'alder'), tree('b', 'alder')],
    });
    expect(action.type).toBe('draw');
  });

  it('plays a strong guest and pays with the cards of the least value', () => {
    const weak = [
      card('guests-siskin-anemone'),
      card('guests-nuthatch-morel'),
      card('guests-mistletoe-anemone'),
    ];
    const { action } = choose('normal', {
      hand: [elk, card('tree-hornbeam-1'), ...weak],
      forest,
    });
    expect(action).toMatchObject({ type: 'play', cardId: elk.id });
    expect(action.type === 'play' && action.pay).not.toContain('tree-hornbeam-1');
  });

  it('pays with a match when the card has a match bonus', () => {
    const stork = card('guests-stork-newt');
    const coldBlooded: PlacedTree = {
      cardId: 'a',
      kind: 'alder',
      guests: { below: { cardId: 'n', kind: 'newt' } },
    };
    const { action } = choose('normal', {
      hand: [
        stork,
        card('tree-yew-1'),
        card('tree-yew-2'),
        card('tree-hornbeam-1'),
        card('tree-hornbeam-2'),
      ],
      forest: [coldBlooded, { ...coldBlooded, cardId: 'b' }, { ...coldBlooded, cardId: 'c' }],
    });
    expect(action).toMatchObject({ type: 'play', cardId: stork.id });
    const paid = action.type === 'play' ? action.pay : [];
    expect([...paid].sort()).toEqual(['tree-hornbeam-1', 'tree-hornbeam-2']);
  });

  it('takes a card of the forest floor that it can use soon', () => {
    const { action } = choose(
      'normal',
      { hand: [card('guests-siskin-newt')], forest },
      { step: 'second-draw', floor: [card('guests-mistletoe-anemone'), elk] },
    );
    expect(action).toEqual({ type: 'draw', source: 'floor', cardId: elk.id });
  });

  it('draws from the pile when the forest floor holds nothing useful', () => {
    const { action } = choose('normal', {}, { step: 'second-draw', floor: [] });
    expect(action).toEqual({ type: 'draw', source: 'pile' });
  });
});

describe('hard bot', () => {
  it('plays out its hand after the second frost card', () => {
    const mine = {
      hand: [card('guests-nuthatch-beetle'), card('guests-siskin-newt')],
      forest: [tree('a', 'alder'), tree('b', 'pine'), tree('c', 'yew')],
    };
    expect(choose('hard', mine, { frost: 0 }).action.type).toBe('draw');
    expect(choose('hard', mine, { frost: 2 }).action.type).toBe('play');
  });

  it('counts a gained card no higher than a paid card after the second frost card', () => {
    const mine = {
      hand: [card('tree-alder-1'), card('guests-siskin-newt')],
      forest: [tree('a', 'alder'), tree('b', 'alder')],
    };
    expect(choose('hard', mine, { frost: 2 }).action.type).toBe('draw');
  });

  it('keeps a card that helps the other forest, unlike the normal bot', () => {
    const played = card('guests-hawkmoth-wildcat');
    const mine = {
      hand: [played, card('tree-alder-5'), card('guests-mistletoe-beetle')],
      forest: [tree('a', 'pine'), tree('b', 'pine')],
    };
    const theirs = [tree('c', 'pine'), tree('d', 'alder')];
    const play = (level: BotLevel) => {
      const state = gameWith({}, { 0: { canSwap: false, ...mine }, 1: { forest: theirs } });
      return chooseAction(deepFreeze(viewFor(state, 0)), level, 'seed');
    };
    expect(play('normal')).toMatchObject({ cardId: played.id, pay: ['tree-alder-5'] });
    expect(play('hard')).toMatchObject({ cardId: played.id, pay: ['guests-mistletoe-beetle'] });
  });

  it('chooses its play by the rest of the hand', () => {
    const played = card('guests-siskin-anemone');
    const forest = [tree('a', 'aspen'), tree('b', 'pine')];
    const theirs = [tree('c', 'rowan'), tree('d', 'rowan')];
    const play = (...rest: string[]) => {
      const state = gameWith(
        {},
        {
          0: { canSwap: false, forest, hand: [played, ...rest.map(card)] },
          1: { forest: theirs },
        },
      );
      return chooseAction(deepFreeze(viewFor(state, 0)), 'hard', 'seed');
    };
    expect(play('guests-bison-wildcat', 'tree-alder-2')).toMatchObject({
      cardId: played.id,
      as: { half: 0 },
    });
    expect(play('guests-weasel-elk', 'tree-rowan-2')).toMatchObject({
      cardId: played.id,
      as: { half: 1 },
    });
  });
});
