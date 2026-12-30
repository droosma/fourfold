import { createDeck, FROST_CARDS } from '@fourfold/engine';
import type { CardId, GameEvent, PlayerIndex } from '@fourfold/engine';
import { cardCount, GUEST_TEXT, SIDE_TEXT, TREE_TEXT } from '../cards/texts';

const CARDS = new Map(createDeck().cards.map((card) => [card.id, card]));

type Played = Extract<GameEvent, { type: 'played' }>;

function playedName({ cardId, as }: Played): string {
  const card = cardId === null ? undefined : CARDS.get(cardId);
  if (as.type === 'bare' || !card) return 'a bare tree';
  if (card.type === 'tree') return TREE_TEXT[card.kind].name;
  const { kind, side } = card.halves[as.type === 'guest' ? as.half : 0];
  return `${GUEST_TEXT[kind].name} ${SIDE_TEXT[side]}`;
}

function takenName(cardId: CardId): string {
  const card = CARDS.get(cardId);
  if (!card) return 'a card';
  if (card.type === 'tree') return TREE_TEXT[card.kind].name;
  return card.halves.map((half) => GUEST_TEXT[half.kind].name).join(' / ');
}

function countOf({ cards }: Extract<GameEvent, { type: 'gained' }>): number {
  return Array.isArray(cards) ? cards.length : cards;
}

function sentenceOf(event: GameEvent): string | null {
  switch (event.type) {
    case 'handSwapped':
      return 'The bot swapped its hand';
    case 'drew':
      return event.card ? `The bot took ${takenName(event.card.id)} from the forest floor` : null;
    case 'played':
      return `The bot played ${playedName(event)}`;
    case 'gained':
      return `The bot got ${cardCount(countOf(event))}`;
    case 'anotherTurn':
      return 'The bot gets another turn';
    case 'frost':
      return `Frost card ${event.count} of ${FROST_CARDS}`;
    case 'floorCleared':
      return 'The forest floor was swept clean';
    default:
      return null;
  }
}

/** What the player has to know of the events: all that the bot did, what the player got, and what happened to both. */
export function botMessage(events: readonly GameEvent[], bot: PlayerIndex): string {
  const sentences: string[] = [];
  let fromPile = 0;
  let got = events.reduce(
    (sum, event) => (event.type === 'gained' && event.player !== bot ? sum + countOf(event) : sum),
    0,
  );
  const flush = () => {
    if (fromPile > 0) sentences.push(`The bot drew ${cardCount(fromPile)} from the pile`);
    fromPile = 0;
  };
  for (const event of events) {
    if ('player' in event && event.player !== bot) {
      if (event.type === 'gained' && got > 0) {
        flush();
        sentences.push(`You got ${cardCount(got)}`);
        got = 0;
      }
      if (event.type === 'anotherTurn') {
        flush();
        sentences.push('You get another turn');
      }
      continue;
    }
    if (event.type === 'drew' && event.source === 'pile') {
      fromPile += 1;
      continue;
    }
    const sentence = sentenceOf(event);
    if (!sentence) continue;
    flush();
    sentences.push(sentence);
  }
  flush();
  return sentences.map((sentence) => `${sentence}.`).join(' ');
}
