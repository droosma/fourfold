import type { FriendItem, Pace } from '@fourfold/protocol';
import { useState } from 'react';
import { useMounted } from '../ui/useMounted';
import { loadGames, TOO_MANY_GAMES } from './games';
import { inviteTtlMs, rememberInvite, sendInvite, sentInvite } from './invite';
import { signInHash } from './signInRoute';

const NOT_SENT = 'Could not send the invite. Try again.';

type Friend = Pick<FriendItem, 'id' | 'name'>;

export function useInvite(returnTo: string, open: (gameId: string) => void) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const mounted = useMounted();

  const signIn = () => window.location.replace(signInHash(returnTo));

  const remember = (gameId: string, { id, name }: Friend, pace: Pace, endsAt: number) =>
    rememberInvite({ gameId, friendshipId: id, name, pace, endsAt });

  function refuse(text: string): void {
    setBusy(false);
    setMessage(text);
  }

  async function openInvite(gameId: string, friend: Friend, pace: Pace): Promise<void> {
    const { games, signedOut } = await loadGames();
    if (!mounted.current) return;
    if (signedOut) return signIn();
    if (!games) return refuse(NOT_SENT);
    if (games.invites.some((invite) => invite.gameId === gameId)) {
      return refuse(`${friend.name} invites you already. Answer that invite first.`);
    }
    const listed = games.open.find((game) => game.gameId === gameId);
    if (!sentInvite(gameId)) {
      const openPace = listed?.pace ?? pace;
      const endsAt = listed?.endsAt ?? (listed?.openedAt ?? Date.now()) + inviteTtlMs(openPace);
      remember(gameId, friend, openPace, endsAt);
    }
    open(gameId);
  }

  async function invite(friend: Friend, pace: Pace): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await sendInvite(friend.id, pace);
    if (result.ok) remember(result.gameId, friend, pace, Date.now() + inviteTtlMs(pace));
    if (!mounted.current) return;
    if (result.ok) return open(result.gameId);
    if (result.reason === 'signed-out') return signIn();
    if (result.reason === 'already-invited') return openInvite(result.gameId!, friend, pace);
    refuse(
      {
        'too-many-games': TOO_MANY_GAMES,
        'not-a-friend': `${friend.name} is not your friend anymore.`,
        failed: NOT_SENT,
      }[result.reason],
    );
  }

  const clear = () => setMessage(null);

  return { invite, busy, message, clear };
}
