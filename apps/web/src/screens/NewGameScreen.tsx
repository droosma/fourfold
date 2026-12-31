import { useEffect, useState } from 'react';
import { useFriends } from '../data/friends';
import { createGame, TOO_MANY_GAMES } from '../data/games';
import { usePace } from '../data/pace';
import { usePlayer } from '../data/player';
import { signInHash } from '../data/signInRoute';
import { useInvite } from '../data/useInvite';
import buttons from '../ui/Button.module.css';
import { useMounted } from '../ui/useMounted';
import { Notice } from './Notice';
import styles from './NewGameScreen.module.css';
import { PaceChoice } from './PaceChoice';
import { ServerAway } from './ServerAway';

const RETURN_TO = '#/new';

const FAILURES = {
  'too-many-games': TOO_MANY_GAMES,
  failed: 'We could not confirm that the game was made. Look on Home before you try again.',
};

export function NewGameScreen({ onHome }: { onHome(): void }) {
  const { state, reload } = usePlayer();
  const [failure, setFailure] = useState<keyof typeof FAILURES | null>(null);
  const mustSignIn =
    state.status === 'signed-out' || (state.status === 'signed-in' && !state.player.nameChosen);
  const ready = state.status === 'signed-in' && !mustSignIn;
  const [pace, setPace] = usePace();
  const [asked, setAsked] = useState(false);
  const mounted = useMounted();
  const { friends, failed } = useFriends(ready);
  const { invite, busy, message } = useInvite(RETURN_TO, (gameId) =>
    window.location.replace(`#/game/${gameId}`),
  );

  useEffect(() => {
    if (mustSignIn) window.location.replace(signInHash(RETURN_TO));
  }, [mustSignIn]);

  function make() {
    setAsked(true);
    void createGame(pace).then((result) => {
      if (!mounted.current) return;
      if (result.ok) window.location.replace(`#/game/${result.gameId}`);
      else if (result.reason === 'signed-out') window.location.replace(signInHash(RETURN_TO));
      else setFailure(result.reason);
    });
  }

  return (
    <Notice title="Play with someone" onHome={onHome}>
      {state.status === 'unreachable' ? (
        <ServerAway onRetry={reload} />
      ) : failure ? (
        <p role="alert">{FAILURES[failure]}</p>
      ) : asked ? (
        <p role="status">Making your game…</p>
      ) : ready ? (
        <>
          <PaceChoice pace={pace} onChange={setPace} />
          <button type="button" className={buttons.go} disabled={busy} onClick={make}>
            Get a link
          </button>
          {failed && !friends && <p>Your friends did not load.</p>}
          {friends && friends.length > 0 && (
            <section className={styles.friends} aria-labelledby="invite-title">
              <h2 id="invite-title">Or invite a friend</h2>
              <p role="alert">{message}</p>
              <ul>
                {friends.map((friend) => (
                  <li key={friend.id}>
                    <button
                      type="button"
                      className={buttons.button}
                      aria-label={`Invite ${friend.name}`}
                      disabled={busy}
                      onClick={() => void invite(friend, pace)}
                    >
                      {friend.name}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      ) : (
        <p role="status">Loading…</p>
      )}
    </Notice>
  );
}
