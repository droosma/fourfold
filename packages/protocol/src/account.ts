import { z } from 'zod';

export const MAX_NAME_LENGTH = 20;

/** Trimmed, then 1 to `MAX_NAME_LENGTH` characters. */
export const PlayerName = z.string().trim().min(1).max(MAX_NAME_LENGTH);

/** The reply of `GET /api/me`. */
export const Me = z.object({
  id: z.string(),
  name: PlayerName,
  nameChosen: z.boolean(),
  createdAt: z.number(),
  showOnline: z.boolean(),
});
export type Me = z.infer<typeof Me>;

/** The body of `PATCH /api/me`. */
export const PatchMe = z.union([
  z.strictObject({ name: PlayerName }),
  z.strictObject({ showOnline: z.boolean() }),
]);

export const PlayerStats = z.object({
  games: z.number().int(),
  won: z.number().int(),
  lost: z.number().int(),
  drawn: z.number().int(),
  winRate: z.number().nullable(),
  averageScore: z.number().nullable(),
  bestScore: z.number().nullable(),
  streak: z.object({ outcome: z.enum(['won', 'lost']), length: z.number().int() }).nullable(),
  strikes: z.number().int(),
});
export type PlayerStats = z.infer<typeof PlayerStats>;

export const AuthConfig = z.object({ dev: z.boolean(), google: z.boolean() });
export type AuthConfig = z.infer<typeof AuthConfig>;
