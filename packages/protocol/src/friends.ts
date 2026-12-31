import { z } from 'zod';

export const FriendStatus = z.enum(['friend', 'asked', 'none']);
export type FriendStatus = z.infer<typeof FriendStatus>;

export const FriendItem = z.object({ id: z.string(), name: z.string() });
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
