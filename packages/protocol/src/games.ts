import { z } from 'zod';

export const Pace = z.enum(['live', 'relaxed']);
export type Pace = z.infer<typeof Pace>;

/** The body of `POST /api/games`. */
export const NewGame = z.strictObject({
  pace: Pace.default('live'),
  /** Keeps the second seat for this friend. */
  friendshipId: z.string().optional(),
});

export const OpenGameItem = z.object({
  gameId: z.string(),
  pace: Pace,
  openedAt: z.number().int(),
  opponent: z.string().nullable(),
  yourTurn: z.boolean(),
  endsAt: z.number().int().nullable(),
  waits: z.literal('link').optional(),
  /** The friend for whom the second seat is kept. */
  invited: z.string().optional(),
});
export type OpenGameItem = z.infer<typeof OpenGameItem>;

export const EndReason = z.enum(['completed', 'resign', 'timeout']);

export const Outcome = z.enum(['won', 'lost', 'draw']);
export type Outcome = z.infer<typeof Outcome>;

export const FinishedGameItem = z.object({
  gameId: z.string(),
  endedAt: z.number().int(),
  pace: Pace,
  opponent: z.string().nullable(),
  outcome: Outcome,
  reason: EndReason,
  /** Your own score first. */
  scores: z.tuple([z.number(), z.number()]),
});
export type FinishedGameItem = z.infer<typeof FinishedGameItem>;

export const RematchItem = z.object({
  gameId: z.string(),
  pace: Pace,
  opponent: z.string(),
  askedAt: z.number().int(),
  endsAt: z.number().int(),
});
export type RematchItem = z.infer<typeof RematchItem>;

export const InviteItem = RematchItem;
export type InviteItem = z.infer<typeof InviteItem>;

export const AlreadyInvited = z.object({
  error: z.literal('already-invited'),
  gameId: z.string(),
});
export type AlreadyInvited = z.infer<typeof AlreadyInvited>;

export const SearchItem = z.object({ endsAt: z.number().int() });
export type SearchItem = z.infer<typeof SearchItem>;

export const SearchReply = z.discriminatedUnion('state', [
  z.object({ state: z.literal('matched'), gameId: z.string() }),
  z.object({ state: z.literal('waiting'), endsAt: z.number().int() }),
]);
export type SearchReply = z.infer<typeof SearchReply>;

export const MyGames = z.object({
  /** The time of the server, to correct the clock of the device. */
  now: z.number().int().optional(),
  open: z.array(OpenGameItem),
  finished: z.array(FinishedGameItem),
  /** The rematch requests that wait for your answer. */
  rematches: z.array(RematchItem),
  /** The invites of friends that wait for your answer. */
  invites: z.array(InviteItem),
  /** Your search for an opponent that waits, at most one. */
  searches: z.array(SearchItem),
});
export type MyGames = z.infer<typeof MyGames>;
