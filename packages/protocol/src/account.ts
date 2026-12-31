import { z } from 'zod';

/** Trimmed, then 1 to 20 characters. */
export const PlayerName = z.string().trim().min(1).max(20);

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
