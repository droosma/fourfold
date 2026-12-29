import type { GameEvent } from './actions';
import { colorsOf } from './cards';
import type { Card } from './cards';
import { countGuest } from './forest';
import { takeTop } from './pile';
import type { PlayAction } from './play';
import { GUESTS, TREES } from './species';
import type { Color, TreeSpecies } from './species';
import { withPlayer } from './state';
import type { GameState, PlayerIndex } from './state';

export type PlayedCard = { card: Card; as: PlayAction['as'] };
type Part = NonNullable<PlayAction['skip']>[number];
export type EffectEvent =
  | { type: 'gained'; player: PlayerIndex; reason: Part; cards: Card[] }
  | { type: 'anotherTurn'; player: PlayerIndex };

type Played = TreeSpecies & { color: Color; lasting: boolean };

const HAND_LIMIT = 10;
const LASTING_PRICE = 2;

function faceOf({ card, as }: PlayedCard): Played | null {
  if (as.type === 'bare') return null;
  if (card.type === 'tree') return { ...TREES[card.kind], color: card.kind, lasting: false };
  if (as.type !== 'guest') return null;
  const { kind, color } = card.halves[as.half];
  return { ...GUESTS[kind], color };
}

function gain(
  state: GameState,
  player: PlayerIndex,
  reason: Part,
  count: number,
): { state: GameState; events: GameEvent[] } {
  const hand = [...state.players[player].hand];
  const cards: Card[] = [];
  const events: GameEvent[] = [];
  let next = state;
  while (cards.length < count && hand.length < HAND_LIMIT && !next.result) {
    const taken = takeTop(next);
    next = taken.state;
    events.push(...taken.events);
    if (!taken.card) break;
    cards.push(taken.card);
    hand.push(taken.card);
  }
  if (cards.length === 0) return { state: next, events };
  const gained: GameEvent = { type: 'gained', player, reason, cards };
  return {
    state: withPlayer(next, player, { ...next.players[player], hand }),
    events: next.result ? [gained, ...events] : [...events, gained],
  };
}

export function applyEffects(
  state: GameState,
  player: PlayerIndex,
  played: PlayedCard,
  paid: readonly Card[],
  skip: readonly Part[],
): { state: GameState; events: GameEvent[]; anotherTurn: boolean } {
  const face = faceOf(played);
  const events: GameEvent[] = [];
  let next = state;
  let anotherTurn = false;
  if (!face) return { state: next, events, anotherTurn };

  const give = (reason: Part, count: number) => {
    if (next.result || skip.includes(reason)) return;
    const gained = gain(next, player, reason, count);
    next = gained.state;
    events.push(...gained.events);
  };

  give('effect', face.draw);

  if (face.price >= LASTING_PRICE) {
    const morels = countGuest(state.players[player].forest, 'morel');
    give('lasting', morels - Number(face.lasting));
  }

  const matched = paid.length > 0 && paid.every((card) => colorsOf(card).includes(face.color));
  if (matched && face.bonus?.type === 'cards') give('bonus', face.bonus.count);
  if (matched && face.bonus?.type === 'turn' && !next.result && !skip.includes('bonus')) {
    anotherTurn = true;
    events.push({ type: 'anotherTurn', player });
  }
  return { state: next, events, anotherTurn };
}
