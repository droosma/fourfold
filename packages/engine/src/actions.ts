import type { Card, CardId } from './cards';
import { takeTop } from './pile';
import { play } from './play';
import type { PlayAction, PlayError, PlayEvent } from './play';
import { err, ok } from './result';
import type { Result } from './result';
import { withPlayer } from './state';
import type { GameResult, GameState, PlayerIndex } from './state';

export type DrawAction =
  { type: 'draw'; source: 'pile' } | { type: 'draw'; source: 'floor'; cardId: CardId };
export type Action = { type: 'swapHand' } | DrawAction | PlayAction;
export type ActionError =
  'game-over' | 'not-your-turn' | 'wrong-step' | 'hand-full' | PlayError | 'cannot-swap';
export type GameEvent =
  | PlayEvent
  | { type: 'handSwapped'; player: PlayerIndex }
  | { type: 'drew'; player: PlayerIndex; source: 'pile' | 'floor'; card: Card | null }
  | { type: 'frost'; count: number }
  | { type: 'turnEnded'; player: PlayerIndex; next: PlayerIndex }
  | { type: 'gameEnded'; result: GameResult };

type Outcome = { state: GameState; events: GameEvent[] };

const HAND_LIMIT = 10;

function endTurn(state: GameState, anotherTurn = false): Outcome {
  const player = state.current;
  const other: PlayerIndex = player === 0 ? 1 : 0;
  const next = anotherTurn ? player : other;
  return {
    state: { ...state, current: next, turn: state.turn + 1, step: 'act' },
    events: [{ type: 'turnEnded', player, next }],
  };
}

function swapHand(state: GameState, player: PlayerIndex): Result<Outcome, ActionError> {
  if (state.step !== 'act') return err('wrong-step');
  const { hand: oldHand, canSwap } = state.players[player];
  if (!canSwap) return err('cannot-swap');

  const events: GameEvent[] = [{ type: 'handSwapped', player }];
  const hand: Card[] = [];
  let next = state;
  while (hand.length < oldHand.length && !next.result) {
    const taken = takeTop(next);
    next = taken.state;
    events.push(...taken.events);
    if (!taken.card) break;
    hand.push(taken.card);
  }
  next = withPlayer(next, player, { ...next.players[player], hand, canSwap: false });
  return ok({ state: next, events });
}

function draw(
  state: GameState,
  player: PlayerIndex,
  action: DrawAction,
): Result<Outcome, ActionError> {
  if (state.players[player].hand.length >= HAND_LIMIT) return err('hand-full');

  let next: GameState;
  let card: Card | null;
  const events: GameEvent[] = [];
  if (action.source === 'floor') {
    card = state.floor.find((open) => open.id === action.cardId) ?? null;
    if (!card) return err('unknown-card');
    next = { ...state, floor: state.floor.filter((open) => open.id !== action.cardId) };
  } else {
    const taken = takeTop(state);
    next = taken.state;
    card = taken.card;
    events.push(...taken.events);
  }
  if (!card) {
    if (!next.result) throw new Error('No card to draw and the game has not ended');
    return ok({ state: next, events });
  }

  const hand = [...next.players[player].hand, card];
  next = withPlayer(next, player, { ...next.players[player], hand, canSwap: false });
  events.push({ type: 'drew', player, source: action.source, card });

  if (state.step === 'act' && hand.length < HAND_LIMIT) {
    return ok({ state: { ...next, step: 'second-draw' }, events });
  }
  const ended = endTurn(next);
  return ok({ state: ended.state, events: [...events, ...ended.events] });
}

export function applyAction(
  state: GameState,
  player: PlayerIndex,
  action: Action,
): Result<Outcome, ActionError> {
  if (state.result) return err('game-over');
  if (player !== state.current) return err('not-your-turn');
  switch (action.type) {
    case 'swapHand':
      return swapHand(state, player);
    case 'draw':
      return draw(state, player, action);
    case 'play': {
      if (state.step !== 'act') return err('wrong-step');
      const played = play(state, player, action);
      if (!played.ok) return played;
      const { state: after, events, anotherTurn } = played.value;
      if (after.result) return ok({ state: after, events });
      const ended = endTurn(after, anotherTurn);
      return ok({ state: ended.state, events: [...events, ...ended.events] });
    }
  }
}
