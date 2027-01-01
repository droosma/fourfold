import { useEffect, useState } from 'react';
import { TOO_MANY_GAMES } from '../data/games';
import { createLiveSearch } from '../data/liveSearch';
import type { LiveSearchState, Refusal } from '../data/liveSearch';
import { usePlayer } from '../data/player';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import styles from './SearchScreen.module.css';
import { ServerAway } from './ServerAway';

const RETURN_TO = '#/search';

const REFUSED_TEXT: Record<Refusal, string> = {
  'too-many-games': TOO_MANY_GAMES,
  replaced: 'You are looking for an opponent in another tab or on another device.',
  'not-joined': 'You did not join in time.',
  unavailable: 'Could not search. Try again.',
};

const clockOf = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

type Props = { onHome(): void; onPlayBot(): void };

function Search({ onHome, onPlayBot, onAgain }: Props & { onAgain(): void }) {
  const [{ phase, waitedMs, gameId, code }, setState] = useState<LiveSearchState>({
    phase: 'connecting',
    waitedMs: 0,
  });
  const [kept, setKept] = useState(false);

  useEffect(() => {
    const search = createLiveSearch();
    search.subscribe(() => setState(search.get()));
    return search.close;
  }, []);

  useEffect(() => {
    if (phase === 'matched') window.location.replace(`#/game/${gameId}`);
  }, [phase, gameId]);

  if (phase === 'refused') {
    return (
      <>
        <p role="alert">{REFUSED_TEXT[code!]}</p>
        <div className={styles.actions}>
          {code !== 'too-many-games' && (
            <button type="button" className={buttons.go} onClick={onAgain}>
              Search again
            </button>
          )}
          <button type="button" className={buttons.button} onClick={onHome}>
            Home
          </button>
        </div>
      </>
    );
  }

  const choosing = phase === 'nobody' && !kept;
  return (
    <>
      <div className={styles.search}>
        <p role="status">
          {phase === 'matched' ? 'Opponent found' : 'Looking for an opponent'}
          {phase === 'connecting' && <small>Connecting…</small>}
        </p>
        <p role="timer" className={styles.time}>
          {clockOf(waitedMs)}
        </p>
      </div>
      <div className={styles.actions}>
        {choosing && (
          <>
            <p role="status">Nobody else is searching right now.</p>
            <button type="button" className={buttons.go} onClick={onPlayBot}>
              Play against the bot
            </button>
            <button type="button" className={buttons.button} onClick={() => setKept(true)}>
              Keep looking
            </button>
          </>
        )}
        <button type="button" className={buttons.button} onClick={onHome}>
          Stop
        </button>
      </div>
    </>
  );
}

export function SearchScreen(props: Props) {
  const { state, reload } = usePlayer();
  const [round, setRound] = useState(0);
  const mustSignIn =
    state.status === 'signed-out' || (state.status === 'signed-in' && !state.player.nameChosen);

  useEffect(() => {
    if (mustSignIn) window.location.replace(signInHash(RETURN_TO));
  }, [mustSignIn]);

  return (
    <div className={styles.screen}>
      <h1>Live game</h1>
      {state.status === 'unreachable' ? (
        <>
          <ServerAway onRetry={reload} />
          <button type="button" className={buttons.button} onClick={props.onHome}>
            Home
          </button>
        </>
      ) : state.status === 'signed-in' && !mustSignIn ? (
        <Search key={round} {...props} onAgain={() => setRound(round + 1)} />
      ) : (
        <p role="status">Loading…</p>
      )}
    </div>
  );
}
