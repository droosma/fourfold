import { z } from 'zod';

/** The reply of `GET /api/push`. */
export const PushConfig = z.object({ publicKey: z.string().nullable() });
export type PushConfig = z.infer<typeof PushConfig>;

const base64url = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^[A-Za-z0-9_-]+$/);

/** The body of `PUT /api/me/push`: the subscription of this browser. */
export const PushSubscriptionBody = z.object({
  endpoint: z.string().max(2000),
  keys: z.object({ p256dh: base64url(100), auth: base64url(30) }),
  turns: z.boolean(),
});
export type PushSubscriptionBody = z.infer<typeof PushSubscriptionBody>;

/** The body of `DELETE /api/me/push`. */
export const PushUnsubscribeBody = PushSubscriptionBody.pick({ endpoint: true });

/** What the server sends to a device. A newer message with the same `tag` replaces the older one. */
export const PushMessage = z.object({ body: z.string(), tag: z.string() });
export type PushMessage = z.infer<typeof PushMessage>;
