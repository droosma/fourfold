import type { ErrorCode } from '@fourfold/protocol';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { usePlayer } from '../data/player';
import { signInHash } from '../data/signInRoute';
import { useOnlineGame } from '../game/useOnlineGame';
import buttons from '../ui/Button.module.css';
import styles from './GameScreen.module.css';
import { ServerAway } from './ServerAway';
import { TableScreen } from './TableScreen';

type Props = { gameId: string; onHome(): void };

const REFUSALS: Partial<Record<ErrorCode, string>> = {
  'room-full': 'This game already has two players.',
  'too-many-games': 'You have too many open games. Finish one first.',
  expired: 'This game is over and no longer there.',
};
const TAKEN_OVER = 'This game is open in another page.';

export function GameScreen({ gameId, onHome }: Props) {
  const { state, reload } = usePlayer();
  const mustSignIn =
    state.status === 'signed-out' || (state.status === 'signed-in' && !state.player.nameChosen);

  useEffect(() => {
    if (mustSignIn) window.location.replace(signInHash(`#/game/${gameId}`));
  }, [mustSignIn, gameId]);

  if (state.status === 'signed-in' && !mustSignIn) {
    return <OnlineGame gameId={gameId} onHome={onHome} />;
  }
  return (
    <Notice onHome={onHome}>
      {state.status === 'unreachable' ? (
        <ServerAway onRetry={reload} />
      ) : (
        <p role="status">Loading…</p>
      )}
    </Notice>
  );
}

function OnlineGame({ gameId, onHome }: Props) {
  const { state, game } = useOnlineGame(gameId);

  if (state.phase === 'refused') {
    return (
      <Notice onHome={onHome}>
        <p role="alert">{(state.refusal && REFUSALS[state.refusal]) ?? TAKEN_OVER}</p>
      </Notice>
    );
  }
  if (!game) {
    return (
      <Notice onHome={onHome}>
        <p role="status">
          {state.phase === 'waiting' ? 'Waiting for the other player…' : 'Opening your game…'}
        </p>
      </Notice>
    );
  }
  return <TableScreen game={game} notice={state.error} onHome={onHome} />;
}

function Notice({ children, onHome }: { children: ReactNode; onHome(): void }) {
  return (
    <div className={styles.screen}>
      <h1>Game</h1>
      {children}
      <button type="button" className={buttons.button} onClick={onHome}>
        Home
      </button>
    </div>
  );
}
