import { z } from 'zod';

export const OpenGameItem = z.object({
  gameId: z.string(),
  openedAt: z.number().int(),
  opponent: z.string().nullable(),
  yourTurn: z.boolean(),
  endsAt: z.number().int().nullable(),
  waits: z.literal('link').optional(),
});
export type OpenGameItem = z.infer<typeof OpenGameItem>;

export const MyGames = z.object({ open: z.array(OpenGameItem) });
export type MyGames = z.infer<typeof MyGames>;
