import { z } from 'zod';

export const BlockRequest = z.object({ gameId: z.string() });
export type BlockRequest = z.infer<typeof BlockRequest>;

export const BlockItem = z.object({ id: z.string(), name: z.string(), blockedAt: z.number() });
export type BlockItem = z.infer<typeof BlockItem>;

export const MyBlocks = z.object({ blocks: z.array(BlockItem) });
export type MyBlocks = z.infer<typeof MyBlocks>;
