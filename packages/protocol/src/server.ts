import { GUESTS, SIDES, TREES } from '@fourfold/engine';
import type { GuestKind, Result, TreeKind } from '@fourfold/engine';
import { z } from 'zod';

import { CardId, PlayedAs, parseMessage } from './client';
import { EndReason, Pace } from './games';

const Seat = z.literal([0, 1]);
const Side = z.enum(SIDES);
const TreeKindName = z.enum(Object.keys(TREES) as TreeKind[]);
const GuestKindName = z.enum(Object.keys(GUESTS) as GuestKind[]);

const GuestHalf = z.object({ kind: GuestKindName, side: Side, color: TreeKindName });

const Card = z.discriminatedUnion('type', [
  z.object({ id: CardId, type: z.literal('tree'), kind: TreeKindName }),
  z.object({
    id: CardId,
    type: z.literal('guests'),
    halves: z.tuple([GuestHalf, GuestHalf]).readonly(),
  }),
]);

const PlacedTree = z.object({
  cardId: CardId,
  kind: z.union([TreeKindName, z.literal('bare')]),
  guests: z.partialRecord(Side, z.object({ cardId: CardId, kind: GuestKindName })),
});

const ForestScore = z.object({
  total: z.number(),
  trees: z.array(
    z.object({
      cardId: CardId,
      tree: z.number(),
      guests: z.partialRecord(Side, z.number()),
      total: z.number(),
    }),
  ),
});

const GameResult = z.object({
  scores: z.array(z.number()),
  winners: z.array(Seat),
  reason: EndReason,
});

/** The engine `PlayerView`: everything one player may see of the game. */
export const PlayerView = z.object({
  seat: Seat,
  current: Seat,
  turn: z.number(),
  step: z.enum(['act', 'second-draw']),
  hand: z.array(Card),
  forest: z.array(PlacedTree),
  score: ForestScore,
  canSwap: z.boolean(),
  others: z.array(
    z.object({
      seat: Seat,
      handCount: z.number(),
      forest: z.array(PlacedTree),
      score: ForestScore,
    }),
  ),
  floor: z.array(Card),
  pileCount: z.number(),
  frost: z.number(),
  result: GameResult.nullable(),
});

/** The engine `GameEvent` as `eventsFor` gives it to one seat. */
export const GameEvent = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('gained'),
    player: Seat,
    reason: z.enum(['effect', 'lasting', 'bonus']),
    cards: z.union([z.array(Card), z.number()]),
  }),
  z.object({ type: z.literal('anotherTurn'), player: Seat }),
  z.object({
    type: z.literal('played'),
    player: Seat,
    cardId: CardId.nullable(),
    as: PlayedAs,
    paid: z.array(CardId),
  }),
  z.object({ type: z.literal('turnedUp'), card: Card }),
  z.object({ type: z.literal('floorCleared'), count: z.number() }),
  z.object({ type: z.literal('handSwapped'), player: Seat }),
  z.object({
    type: z.literal('drew'),
    player: Seat,
    source: z.enum(['pile', 'floor']),
    card: Card.nullable(),
  }),
  z.object({ type: z.literal('frost'), count: z.number() }),
  z.object({ type: z.literal('turnEnded'), player: Seat, next: Seat }),
  z.object({ type: z.literal('gameEnded'), result: GameResult }),
]);

/** An engine `ActionError`, or one of the codes of the server. */
export const ErrorCode = z.enum([
  'game-over',
  'not-your-turn',
  'wrong-step',
  'hand-full',
  'unknown-card',
  'unknown-tree',
  'side-taken',
  'wrong-payment',
  'wrong-card-type',
  'cannot-swap',
  'bad-message',
  'not-joined',
  'not-started',
  'room-full',
  'too-many-games',
  'claim-too-early',
  'claim-own-turn',
  'expired',
  'unavailable',
  'account-deleted',
  'invite-declined',
  'invite-expired',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const SeatInfo = z.object({ name: z.string().nullable(), connected: z.boolean() });
export type SeatInfo = z.infer<typeof SeatInfo>;

/** Epoch milliseconds. */
const Time = z.number().int();

export const ServerMessage = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('joined'),
    seat: Seat,
    gameId: z.string(),
    pace: Pace,
    /** null while the other seat is empty. */
    opponentName: z.string().nullable(),
    /** The time left of the invite link, only while the other seat is empty. */
    linkMsLeft: z.number().int().nonnegative().optional(),
  }),
  z.object({
    type: z.literal('state'),
    view: PlayerView,
    seats: z.tuple([SeatInfo, SeatInfo]),
    /** When the time of the current turn is over. */
    deadline: Time.nullable(),
    /** The time left until the deadline when the server sent this message. */
    msLeft: z.number().int().nonnegative().nullable(),
    /** What the other player did since your last turn: only in a relaxed game, after `join`. */
    lastMoves: z.array(GameEvent).optional(),
  }),
  z.object({ type: z.literal('events'), events: z.array(GameEvent) }),
  z.object({
    type: z.literal('gameOver'),
    result: GameResult,
    startedAt: Time,
    endedAt: Time,
    /** Who asked for a rematch, by seat. */
    rematchVotes: z.tuple([z.boolean(), z.boolean()]),
    rematchGameId: z.string().nullable(),
    /** Only when a rematch was just refused: the seat that cannot start it or declined it. */
    rematchRefused: z
      .object({ reason: z.enum(['too-many-games', 'player-gone', 'declined']), seat: Seat })
      .optional(),
  }),
  z.object({ type: z.literal('error'), code: ErrorCode, message: z.string() }),
]);
export type ServerMessage = z.infer<typeof ServerMessage>;

export function parseServerMessage(raw: string): Result<ServerMessage, 'bad-json' | 'bad-message'> {
  return parseMessage(ServerMessage, raw);
}

/** Plain text frames, answered outside the messages above. */
export const PING = 'ping';
export const PONG = 'pong';
