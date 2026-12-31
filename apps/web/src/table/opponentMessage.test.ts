import { createDeck } from '@fourfold/engine';
import type { GameEvent } from '@fourfold/engine';
import { describe, expect, it } from 'vitest';
import { cardWith } from '../cards/testCards';
import { opponentMessage } from './opponentMessage';

const alder = cardWith('alder');
const morel = createDeck().cards.find((c) => c.type === 'guests' && c.halves[1].kind === 'morel')!;

const pileDraw: GameEvent = { type: 'drew', player: 1, source: 'pile', card: null };
const played = (cardId: string | null, as: 'tree' | 'bare'): GameEvent => ({
  type: 'played',
  player: 1,
  cardId,
  as: { type: as },
  paid: [],
});

describe('opponentMessage', () => {
  it.each<[string, GameEvent[], string]>([
    ['nothing', [], ''],
    ['two draws', [pileDraw, pileDraw], 'The bot drew 2 cards from the pile.'],
    ['a tree', [played(alder.id, 'tree')], 'The bot played Alder.'],
    ['a face-down card', [played(null, 'bare')], 'The bot played a bare tree.'],
    [
      'a card from the floor',
      [{ type: 'drew', player: 1, source: 'floor', card: morel }],
      `The bot took ${morel.type === 'guests' ? morel.halves[0].kind : ''} / Morel from the forest floor.`,
    ],
    [
      'the rest of a turn',
      [
        { type: 'handSwapped', player: 1 },
        { type: 'gained', player: 1, reason: 'effect', cards: 1 },
        { type: 'anotherTurn', player: 1 },
        { type: 'floorCleared', count: 10 },
        pileDraw,
        { type: 'turnEnded', player: 1, next: 0 },
      ],
      'The bot swapped its hand. The bot got 1 card. The bot gets another turn. The forest floor was swept clean. The bot drew 1 card from the pile.',
    ],
    [
      'only the frost of the turn of the player',
      [
        { type: 'frost', count: 2 },
        { type: 'drew', player: 0, source: 'pile', card: alder },
        { type: 'turnEnded', player: 0, next: 1 },
      ],
      'Frost card 2 of 3.',
    ],
    [
      'the cards of an effect and a bonus of the player in one sentence, and another turn',
      [
        { type: 'gained', player: 0, reason: 'effect', cards: [alder] },
        { type: 'frost', count: 1 },
        { type: 'gained', player: 0, reason: 'bonus', cards: [morel] },
        { type: 'anotherTurn', player: 0 },
      ],
      'You got 2 cards. Frost card 1 of 3. You get another turn.',
    ],
    [
      'the card of an effect of the player before the turn of the bot',
      [{ type: 'gained', player: 0, reason: 'effect', cards: [alder] }, pileDraw],
      'You got 1 card. The bot drew 1 card from the pile.',
    ],
  ])('tells of %s', (_, events, message) => {
    expect(opponentMessage(events, 1, { name: 'Bot', bot: true }).toLowerCase()).toBe(
      message.toLowerCase(),
    );
  });

  it('calls a person by name, also when the own seat is 1', () => {
    const events: GameEvent[] = [
      { type: 'handSwapped', player: 0 },
      { type: 'drew', player: 0, source: 'pile', card: null },
      { type: 'drew', player: 0, source: 'floor', card: alder },
      { type: 'played', player: 0, cardId: alder.id, as: { type: 'tree' }, paid: [] },
      { type: 'gained', player: 0, reason: 'effect', cards: 2 },
      { type: 'anotherTurn', player: 0 },
      { type: 'gained', player: 1, reason: 'effect', cards: [morel] },
    ];
    expect(opponentMessage(events, 0, { name: 'Ben', bot: false })).toBe(
      'Ben swapped their hand. Ben drew 1 card from the pile. Ben took Alder from the forest floor. Ben played Alder. Ben got 2 cards. Ben gets another turn. You got 1 card.',
    );
  });

  it('says their of a person with the name of the bot', () => {
    const events: GameEvent[] = [{ type: 'handSwapped', player: 1 }];
    expect(opponentMessage(events, 1, { name: 'The bot', bot: false })).toBe(
      'The bot swapped their hand.',
    );
  });
});
