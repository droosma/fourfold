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

export const MyGames = z.object({ open: z.array(OpenGameItem) });
export type MyGames = z.infer<typeof MyGames>;
