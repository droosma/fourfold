import { HAND_LIMIT, err, ok } from '@fourfold/engine';
import type { Result } from '@fourfold/engine';
import { z } from 'zod';

/** Far above the length of any card id of the deck. */
export const CardId = z.string().min(1).max(64);

/** A card never pays for itself, so a full hand pays with one card less. */
const Payment = z.array(CardId).max(HAND_LIMIT - 1);

export const PlayedAs = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('tree') }),
  z.strictObject({ type: z.literal('bare') }),
  z.strictObject({
    type: z.literal('guest'),
    half: z.literal([0, 1]),
    treeId: CardId,
  }),
]);

/** The engine `Action`: the server passes it to `applyAction` unchanged. */
export const Action = z.union([
  z.strictObject({ type: z.literal('swapHand') }),
  z.strictObject({ type: z.literal('draw'), source: z.literal('pile') }),
  z.strictObject({ type: z.literal('draw'), source: z.literal('floor'), cardId: CardId }),
  z.strictObject({
    type: z.literal('play'),
    cardId: CardId,
    as: PlayedAs,
    pay: Payment,
    skip: z
      .array(z.enum(['effect', 'lasting', 'bonus']))
      .max(3)
      .optional(),
  }),
]);

export const ClientMessage = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('join') }),
  z.strictObject({ type: z.literal('act'), action: Action }),
  z.strictObject({ type: z.literal('resign') }),
  z.strictObject({ type: z.literal('claimTimeout') }),
  z.strictObject({ type: z.literal('rematch') }),
  /** A hidden page does not count as having the game open. */
  z.strictObject({ type: z.literal('visibility'), hidden: z.boolean() }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

export function parseMessage<T>(
  schema: z.ZodType<T>,
  raw: string,
): Result<T, 'bad-json' | 'bad-message'> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return err('bad-json');
  }
  const result = schema.safeParse(parsed);
  return result.success ? ok(result.data) : err('bad-message');
}

export function parseClientMessage(raw: string): Result<ClientMessage, 'bad-json' | 'bad-message'> {
  return parseMessage(ClientMessage, raw);
}
