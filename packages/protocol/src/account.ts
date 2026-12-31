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
});
export type Me = z.infer<typeof Me>;

/** The body of `PATCH /api/me`. */
export const PatchMe = z.strictObject({ name: PlayerName });
