import { useState } from 'react';
import { TOO_MANY_GAMES } from '../data/games';
import { searchOpponent } from '../data/search';
import { signInHash } from '../data/signInRoute';
import { useMounted } from '../ui/useMounted';

const FAILURES = {
  'too-many-games': TOO_MANY_GAMES,
  failed: 'We could not confirm the search. Look on Home before you try again.',
};

type Options = {
  returnTo: string;
  onOpenGame(gameId: string): void;
  onWaiting(): void;
  onFailed(): void;
};

export function useSearch({ returnTo, onOpenGame, onWaiting, onFailed }: Options) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const mounted = useMounted();

  async function search(): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await searchOpponent();
    if (!mounted.current) return;
    if (result.state === 'matched') return onOpenGame(result.gameId);
    if (result.state === 'failed' && result.reason === 'signed-out') {
      window.location.replace(signInHash(returnTo));
      return;
    }
    setBusy(false);
    if (result.state === 'waiting') return onWaiting();
    setMessage(FAILURES[result.reason as keyof typeof FAILURES]);
    onFailed();
  }

  return { search, busy, message };
}
