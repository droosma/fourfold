import type { Result } from '@fourfold/engine';
import { z } from 'zod';

import { parseMessage } from './client';

export const LiveSearchMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('searching'), waitedMs: z.number().int().nonnegative() }),
  z.object({ type: z.literal('nobody') }),
  z.object({ type: z.literal('matched'), gameId: z.string() }),
  z.object({
    type: z.literal('refused'),
    code: z.enum(['too-many-games', 'replaced', 'not-joined', 'unavailable']),
  }),
]);
export type LiveSearchMessage = z.infer<typeof LiveSearchMessage>;

export function parseLiveSearchMessage(
  raw: string,
): Result<LiveSearchMessage, 'bad-json' | 'bad-message'> {
  return parseMessage(LiveSearchMessage, raw);
}
