import type { MyGames } from '@fourfold/protocol';
import { useEffect, useState } from 'react';
import { formatTimeLeft, PACE_TEXT } from '../data/relaxed';
import { followSearch, forgetSearch, keepSearch, stopSearch } from '../data/search';
import type { Followed } from '../data/search';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import { useMounted } from '../ui/useMounted';
import { useSearch } from './useSearch';
import styles from './WaitingRequests.module.css';

const NOTHING: Followed = { waiting: null, found: null, missed: false };

export function useFollowedSearch(games: MyGames | null) {
  const [, setDismissed] = useState(0);
  const followed = games ? followSearch(games, Date.now()) : NOTHING;

  useEffect(() => {
    if (games) keepSearch(games, Date.now());
  }, [games]);

  const dismiss = () => {
    forgetSearch();
    setDismissed((count) => count + 1);
  };

  return { games, followed, dismiss };
}

type Props = {
  search: ReturnType<typeof useFollowedSearch>;
  returnTo: string;
  onOpenGame(gameId: string): void;
  onChanged(): void;
};

export function Searches({ search, returnTo, onOpenGame, onChanged }: Props) {
  const { games, followed, dismiss } = search;
  const { waiting, found, missed } = followed;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [stoppedIn, setStoppedIn] = useState<MyGames | null>(null);
  const mounted = useMounted();
  const again = useSearch({
    returnTo,
    onOpenGame,
    onWaiting: onChanged,
    onFailed: onChanged,
  });

  async function stop() {
    setBusy(true);
    setFailed(false);
    const result = await stopSearch();
    if (!mounted.current) return;
    setBusy(false);
    if (result === 'signed-out') window.location.replace(signInHash(returnTo));
    else if (result === 'failed') setFailed(true);
    else {
      if (result === 'stopped') {
        dismiss();
        setStoppedIn(games);
      }
      onChanged();
    }
  }

  function play(gameId: string) {
    dismiss();
    onOpenGame(gameId);
  }

  function decline() {
    dismiss();
    onChanged();
  }

  return (
    <div className={styles.requests} role="status" aria-atomic="false">
      {found && (
        <section className={styles.request} aria-label="Opponent found">
          <p>
            <strong>{`Your game against ${found.opponent ?? 'Deleted player'} has started`}</strong>
          </p>
          <button type="button" className={buttons.go} onClick={() => play(found.gameId)}>
            Play
          </button>
        </section>
      )}
      {waiting && games !== stoppedIn && (
        <section className={styles.request} aria-label="Search for an opponent">
          <p>
            <strong>Looking for an opponent</strong>
            <small aria-live="off">
              {PACE_TEXT.relaxed} · {formatTimeLeft(waiting.endsAt, Date.now())} left
            </small>
          </p>
          <button
            type="button"
            className={buttons.button}
            disabled={busy}
            onClick={() => void stop()}
          >
            Stop
          </button>
        </section>
      )}
      {missed && (
        <section className={styles.request} aria-label="Nobody found">
          <p>
            <strong>Nobody wanted to play this week. Search again?</strong>
          </p>
          <div className={styles.actions}>
            <button
              type="button"
              className={buttons.go}
              disabled={again.busy}
              onClick={() => void again.search()}
            >
              Search again
            </button>
            <button
              type="button"
              className={buttons.button}
              disabled={again.busy}
              onClick={decline}
            >
              No thanks
            </button>
          </div>
        </section>
      )}
      {failed && waiting && <p className={styles.message}>Could not stop the search. Try again.</p>}
      {again.message && <p className={styles.message}>{again.message}</p>}
    </div>
  );
}
