import type { PlayerIndex } from '@fourfold/engine';
import { useEffect, useRef, useState } from 'react';
import type { RematchState } from '../data/gameConnection';
import { signInHash } from '../data/signInRoute';
import type { OnlineTable } from '../table/tableGame';
import buttons from '../ui/Button.module.css';
import styles from './ResultSheet.module.css';

type Props = { seat: PlayerIndex; opponent: string; online: OnlineTable };

function refusalText(
  { reason, seat: refuser }: NonNullable<RematchState['refused']>,
  seat: PlayerIndex,
  opponent: string,
): string {
  const mine = refuser === seat;
  if (reason === 'declined') {
    return mine ? 'You declined the rematch.' : `${opponent} does not want a rematch now.`;
  }
  if (reason === 'player-gone') {
    return mine ? 'Your account no longer exists.' : `${opponent} deleted the account.`;
  }
  return mine
    ? 'You have too many open games. Finish one first.'
    : `${opponent} has too many open games.`;
}

function stageOf({ rematch, connected }: OnlineTable, seat: PlayerIndex, opponent: string) {
  if (!connected) return { text: 'Not connected. A rematch is not possible now.' };
  if (rematch?.gameId) return { text: 'Opening the new game…' };
  const mine = rematch?.votes[seat];
  const theirs = rematch?.votes[seat === 0 ? 1 : 0];
  if (mine && theirs) return { text: 'Starting the new game…' };
  if (mine) return { text: `Waiting for ${opponent}…` };
  if (theirs) return { text: `${opponent} wants to play again.`, ask: true, decline: true };
  const refused = rematch?.refused;
  if (!refused) return { text: '', ask: true };
  return { text: refusalText(refused, seat, opponent), ask: refused.reason !== 'player-gone' };
}

export function ResultRematch({ seat, opponent, online }: Props) {
  const { text, ask, decline } = stageOf(online, seat, opponent);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (failed && !decline) setFailed(false);
  const line = useRef<HTMLParagraphElement>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function playAgain() {
    setFailed(false);
    line.current?.focus();
    online.askRematch();
  }

  async function noThanks() {
    setBusy(true);
    setFailed(false);
    line.current?.focus();
    const result = await online.declineRematch();
    if (!mounted.current) return;
    setBusy(false);
    if (result === 'signed-out') window.location.replace(signInHash(window.location.hash));
    else setFailed(result === 'failed');
  }

  return (
    <>
      <p ref={line} className={styles.rematch} role="status" tabIndex={-1}>
        {failed ? 'Could not send your answer. Try again.' : text}
      </p>
      {ask && (
        <button type="button" className={buttons.go} disabled={busy} onClick={playAgain}>
          Play again
        </button>
      )}
      {decline && (
        <button
          type="button"
          className={buttons.button}
          disabled={busy}
          onClick={() => void noThanks()}
        >
          No thanks
        </button>
      )}
    </>
  );
}
