import { z } from 'zod';

export const FriendStatus = z.enum(['friend', 'asked', 'none']);
export type FriendStatus = z.infer<typeof FriendStatus>;

export const VISIBLE_HEADER = 'X-Fourfold-Visible';

export const SIGN_MS = 60_000;

export const Presence = z.enum(['online', 'in-game']);
export type Presence = z.infer<typeof Presence>;

export const FriendItem = z.object({
  id: z.string(),
  name: z.string(),
  presence: Presence.optional(),
});
export type FriendItem = z.infer<typeof FriendItem>;

export const MyFriends = z.object({
  friends: z.array(FriendItem),
  requests: z.array(FriendItem),
});
export type MyFriends = z.infer<typeof MyFriends>;

export const FriendState = z.object({ friend: FriendStatus });
export type FriendState = z.infer<typeof FriendState>;

export const FriendAsked = z.object({ friend: FriendStatus.exclude(['none']) });
export type FriendAsked = z.infer<typeof FriendAsked>;

export const FriendLimit = z.object({
  error: z.enum(['too-many-friends', 'too-many-requests']),
  player: z.enum(['you', 'opponent']),
});
export type FriendLimit = z.infer<typeof FriendLimit>;

export const FriendLinkCode = z.object({ code: z.string().min(1).max(100) });
export type FriendLinkCode = z.infer<typeof FriendLinkCode>;

export const FriendLinkId = z.object({ id: z.string() });
export type FriendLinkId = z.infer<typeof FriendLinkId>;

export const FriendLink = FriendLinkId.extend(FriendLinkCode.shape).extend({ endsAt: z.number() });
export type FriendLink = z.infer<typeof FriendLink>;

export const MAX_LINK_NAME = 30;

export const FriendLinkName = z.object({ name: z.string().trim().max(MAX_LINK_NAME) });
export type FriendLinkName = z.infer<typeof FriendLinkName>;

export const FriendLinkItem = FriendLinkId.extend({
  name: z.string().nullable(),
  madeAt: z.number(),
  endsAt: z.number(),
  joins: z.number().int().nonnegative(),
});
export type FriendLinkItem = z.infer<typeof FriendLinkItem>;

export const MyFriendLinks = z.object({ links: z.array(FriendLinkItem) });
export type MyFriendLinks = z.infer<typeof MyFriendLinks>;

export const FriendLinkView = z.discriminatedUnion('state', [
  z.object({ state: z.literal('ask'), name: z.string() }),
  z.object({ state: z.literal('own') }),
  z.object({ state: z.literal('friends'), name: z.string() }),
  z.object({ state: z.literal('full'), name: z.string(), player: FriendLimit.shape.player }),
]);
export type FriendLinkView = z.infer<typeof FriendLinkView>;
