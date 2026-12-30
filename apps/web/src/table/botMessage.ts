import { createDeck } from '@fourfold/engine';
import type { CardId, GameEvent, PlayerIndex } from '@fourfold/engine';
import { GUEST_TEXT, SIDE_TEXT, TREE_TEXT } from '../cards/texts';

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

const cardCount = (count: number) => (count === 1 ? '1 card' : `${count} cards`);

function sentenceOf(event: GameEvent): string | null {
  switch (event.type) {
    case 'handSwapped':
      return 'The bot swapped its hand';
    case 'drew':
      return event.card ? `The bot took ${takenName(event.card.id)} from the forest floor` : null;
    case 'played':
      return `The bot played ${playedName(event)}`;
    case 'gained':
      return `The bot got ${cardCount(Array.isArray(event.cards) ? event.cards.length : event.cards)}`;
    case 'anotherTurn':
      return 'The bot gets another turn';
    case 'frost':
      return `Frost card ${event.count} of 3`;
    case 'floorCleared':
      return 'The forest floor was swept clean';
    default:
      return null;
  }
}

/** What the player has to know of the events: all that the bot did, and what happened to both. */
export function botMessage(events: readonly GameEvent[], bot: PlayerIndex): string {
  const sentences: string[] = [];
  let fromPile = 0;
  const flush = () => {
    if (fromPile > 0) sentences.push(`The bot drew ${cardCount(fromPile)} from the pile`);
    fromPile = 0;
  };
  for (const event of events) {
    if ('player' in event && event.player !== bot) continue;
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
