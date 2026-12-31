import { z } from 'zod';

export const Pace = z.enum(['live', 'relaxed']);
export type Pace = z.infer<typeof Pace>;

/** The body of `POST /api/games`. */
export const NewGame = z.strictObject({ pace: Pace.default('live') });

export const OpenGameItem = z.object({
  gameId: z.string(),
  pace: Pace,
  openedAt: z.number().int(),
  opponent: z.string().nullable(),
  yourTurn: z.boolean(),
  endsAt: z.number().int().nullable(),
  waits: z.literal('link').optional(),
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
  endsAt: z.number().int(),
});
export type RematchItem = z.infer<typeof RematchItem>;

export const MyGames = z.object({
  open: z.array(OpenGameItem),
  finished: z.array(FinishedGameItem),
  /** The rematch requests that wait for your answer. */
  rematches: z.array(RematchItem),
});
export type MyGames = z.infer<typeof MyGames>;
