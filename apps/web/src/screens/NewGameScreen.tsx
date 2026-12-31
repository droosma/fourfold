import { useEffect, useRef, useState } from 'react';
import { createGame } from '../data/games';
import { usePace } from '../data/pace';
import { usePlayer } from '../data/player';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import { Notice } from './Notice';
import { PaceChoice } from './PaceChoice';
import { ServerAway } from './ServerAway';

const RETURN_TO = '#/new';

const FAILURES = {
  'too-many-games': 'You have too many open games. Finish or cancel one first.',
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
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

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
          <button type="button" className={buttons.go} onClick={make}>
            Get a link
          </button>
        </>
      ) : (
        <p role="status">Loading…</p>
      )}
    </Notice>
  );
}
