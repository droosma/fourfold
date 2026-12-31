import { useEffect, useRef, useState } from 'react';
import { createGame } from '../data/games';
import { usePlayer } from '../data/player';
import { signInHash } from '../data/signInRoute';
import { Notice } from './Notice';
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
  const asked = useRef(false);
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

  useEffect(() => {
    if (!ready || asked.current) return;
    asked.current = true;
    void createGame().then((result) => {
      if (!mounted.current) return;
      if (result.ok) window.location.replace(`#/game/${result.gameId}`);
      else if (result.reason === 'signed-out') window.location.replace(signInHash(RETURN_TO));
      else setFailure(result.reason);
    });
  }, [ready]);

  return (
    <Notice onHome={onHome}>
      {state.status === 'unreachable' ? (
        <ServerAway onRetry={reload} />
      ) : failure ? (
        <p role="alert">{FAILURES[failure]}</p>
      ) : (
        <p role="status">Making your game…</p>
      )}
    </Notice>
  );
}
