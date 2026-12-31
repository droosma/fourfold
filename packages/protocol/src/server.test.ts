import { applyAction, chooseAction, concede, eventsFor, newGame, viewFor } from '@fourfold/engine';
import type {
  ActionError,
  BotLevel,
  GameEvent,
  GameState,
  PlayerIndex,
  PlayerView,
} from '@fourfold/engine';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { parseClientMessage, parseServerMessage } from './index';
import type { ErrorCode, ServerMessage } from './index';

const GAMES = 20;
const ACTION_LIMIT = 1000;
const TIMEOUT = 60_000;
const SEATS = [0, 1] as const;

const parseJson = (message: unknown) => parseServerMessage(JSON.stringify(message));

const bad = { ok: false, error: 'bad-message' };

function expectToPass(message: unknown) {
  expect(parseJson(message)).toStrictEqual({ ok: true, value: message });
}

const seats = [
  { name: 'Ada', connected: true },
  { name: null, connected: false },
];
const stateMessage = (state: GameState, seat: PlayerIndex) => ({
  type: 'state',
  view: viewFor(state, seat),
  seats,
  deadline: state.result ? null : 1_800_000_000_000,
  msLeft: state.result ? null : 60_000,
});

function expectChangeToPass(state: GameState, events: GameEvent[]) {
  for (const seat of SEATS) {
    expectToPass({ type: 'events', events: eventsFor(events, seat) });
    expectToPass(stateMessage(state, seat));
  }
  if (!state.result) return;
  expectToPass({
    type: 'gameOver',
    result: state.result,
    startedAt: 1_800_000_000_000,
    endedAt: 1_800_000_120_000,
    rematchVotes: [false, false],
    rematchGameId: null,
  });
}

function playAndCheck(seed: string, levels: [BotLevel, BotLevel], seen: Set<string>) {
  let state = newGame(seed, 0);
  expectChangeToPass(state, []);
  for (let actions = 0; !state.result; actions++) {
    if (actions === ACTION_LIMIT) throw new Error(`Game ${seed} has no end`);
    const player = state.current;
    const action = chooseAction(viewFor(state, player), levels[player], seed);
    expect(parseClientMessage(JSON.stringify({ type: 'act', action }))).toStrictEqual({
      ok: true,
      value: { type: 'act', action },
    });
    const applied = applyAction(state, player, action);
    if (!applied.ok) throw new Error(`Game ${seed}: ${applied.error}`);
    state = applied.value.state;
    expectChangeToPass(state, applied.value.events);
    for (const event of applied.value.events) seen.add(event.type);
  }
}

const view = viewFor(newGame('seed', 0), 0);
const state = { type: 'state', view, seats, deadline: 1_800_000_000_000, msLeft: 60_000 };
const joined = { type: 'joined', seat: 1, gameId: 'game-1', pace: 'live', opponentName: 'Ada' };
const result = { scores: [3, 4], winners: [1], reason: 'completed' };
const gameOver = {
  type: 'gameOver',
  result,
  startedAt: 1,
  endedAt: 2,
  rematchVotes: [false, false],
  rematchGameId: null,
};

describe('parseServerMessage', () => {
  it(
    `passes every message of ${GAMES} random games`,
    () => {
      const seen = new Set<string>();
      for (let game = 0; game < GAMES; game++) {
        const levels: [BotLevel, BotLevel] = game % 2 ? ['easy', 'normal'] : ['normal', 'easy'];
        playAndCheck(`protocol-${game}`, levels, seen);
      }
      expect([...seen].sort()).toEqual([
        'anotherTurn',
        'drew',
        'floorCleared',
        'frost',
        'gained',
        'gameEnded',
        'handSwapped',
        'played',
        'turnEnded',
        'turnedUp',
      ]);
    },
    TIMEOUT,
  );

  it.each(['resign', 'timeout'] as const)('passes the messages of a game ended by %s', (reason) => {
    const conceded = concede(newGame('seed', 0), 0, reason);
    if (!conceded.ok) throw new Error(conceded.error);
    expectChangeToPass(conceded.value.state, conceded.value.events);
  });

  it.each([
    joined,
    { ...joined, opponentName: null },
    { ...joined, pace: 'relaxed' },
    { type: 'error', code: 'not-your-turn', message: 'Refused.' },
    { type: 'error', code: 'room-full', message: 'Refused.' },
  ])('passes %j', (message) => {
    expectToPass(message);
  });

  it.each<[string, unknown]>([
    ['an unknown type', { type: 'fly' }],
    ['a third seat', { ...joined, seat: 2 }],
    ['an unknown pace', { ...joined, pace: 'slow' }],
    ['a joined without a game', { ...joined, gameId: undefined }],
    ['a view without a hand', { ...state, view: { ...view, hand: undefined } }],
    ['an unknown card', { ...state, view: { ...view, floor: [{ id: 'a', type: 'frost' }] } }],
    ['one seat', { ...state, seats: [seats[0]] }],
    ['three seats', { ...state, seats: [...seats, seats[0]] }],
    ['a state without a deadline', { ...state, deadline: undefined }],
    ['a broken deadline', { ...state, deadline: 1.5 }],
    ['a state without the time left', { ...state, msLeft: undefined }],
    ['a negative time left', { ...state, msLeft: -1 }],
    ['a draw without a card field', { type: 'events', events: [{ type: 'drew', player: 0 }] }],
    ['an unknown event', { type: 'events', events: [{ type: 'flew' }] }],
    ['an unknown error code', { type: 'error', code: 'oops', message: 'Refused.' }],
    ['an unknown end', { ...gameOver, result: { ...result, reason: 'draw' } }],
    ['a game over without its end', { ...gameOver, endedAt: undefined }],
  ])('refuses %s', (_case, message) => {
    expect(parseJson(message)).toEqual(bad);
  });

  it('refuses text that is not JSON', () => {
    expect(parseServerMessage('{oops}')).toEqual({ ok: false, error: 'bad-json' });
  });
});

describe('ServerMessage types', () => {
  type Message<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

  it('types the view, the events and the result as the engine does', () => {
    expectTypeOf<Message<'state'>['view']>().toEqualTypeOf<PlayerView>();
    expectTypeOf<Message<'events'>['events'][number]>().toEqualTypeOf<GameEvent>();
    expectTypeOf<Message<'gameOver'>['result']>().toEqualTypeOf<NonNullable<GameState['result']>>();
  });

  it('has each engine error code and the codes of the server', () => {
    expectTypeOf<Extract<ErrorCode, ActionError>>().toEqualTypeOf<ActionError>();
    expectTypeOf<Exclude<ErrorCode, ActionError>>().toEqualTypeOf<
      | 'bad-message'
      | 'not-joined'
      | 'not-started'
      | 'room-full'
      | 'too-many-games'
      | 'claim-too-early'
      | 'claim-own-turn'
      | 'expired'
      | 'unavailable'
      | 'account-deleted'
      | 'invite-declined'
      | 'invite-expired'
    >();
  });
});
