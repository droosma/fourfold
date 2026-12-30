import type { GameEvent } from './actions';
import type { Card } from './cards';
import { countGuest } from './forest';
import { isMatch, speciesOf } from './moves';
import { takeTop } from './pile';
import type { PlayAction } from './play';
import { LASTING_PRICE } from './species';
import { HAND_LIMIT, withPlayer } from './state';
import type { GameState, PlayerIndex } from './state';

export type PlayedCard = { card: Card; as: PlayAction['as'] };
type Part = NonNullable<PlayAction['skip']>[number];
export type EffectEvent =
  | { type: 'gained'; player: PlayerIndex; reason: Part; cards: Card[] | number }
  | { type: 'anotherTurn'; player: PlayerIndex };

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
  const species = speciesOf(played.card, played.as);
  const events: GameEvent[] = [];
  let next = state;
  let anotherTurn = false;
  if (!species) return { state: next, events, anotherTurn };

  const give = (reason: Part, count: number) => {
    if (next.result || skip.includes(reason)) return;
    const gained = gain(next, player, reason, count);
    next = gained.state;
    events.push(...gained.events);
  };

  give('effect', species.draw);

  if (species.price >= LASTING_PRICE) {
    const morels = countGuest(state.players[player].forest, 'morel');
    const itself = 'lasting' in species && species.lasting;
    give('lasting', morels - Number(itself));
  }

  const matched = isMatch(played.card, played.as, paid);
  if (matched && species.bonus?.type === 'cards') give('bonus', species.bonus.count);
  if (matched && species.bonus?.type === 'turn' && !next.result && !skip.includes('bonus')) {
    anotherTurn = true;
    events.push({ type: 'anotherTurn', player });
  }
  return { state: next, events, anotherTurn };
}
