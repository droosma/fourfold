import type { Pace } from '@fourfold/protocol';
import { useState, useSyncExternalStore } from 'react';
import { formatTimeLeft } from '../data/relaxed';
import buttons from '../ui/Button.module.css';
import styles from './TurnTimer.module.css';

export const URGENT_SECONDS = 10;

type Props = {
  pace: Pace;
  /** On the clock of this device. */
  endsAt: number;
  mine: boolean;
  opponent: string;
  /** True while a move cannot be sent. */
  blocked: boolean;
  onClaim(): void;
};

function everySoOften(changed: () => void) {
  const timer = setInterval(changed, 200);
  return () => clearInterval(timer);
}

function useSecondsLeft(endsAt: number): number {
  return useSyncExternalStore(everySoOften, () =>
    Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)),
  );
}

export function TurnTimer({ pace, endsAt, mine, opponent, blocked, onClaim }: Props) {
  const seconds = useSecondsLeft(endsAt);
  const over = seconds === 0;
  const urgent = pace === 'live' && !over && seconds < URGENT_SECONDS;
  const whose = mine ? 'your turn' : `the turn of ${opponent}`;
  const long = pace === 'relaxed' ? `${formatTimeLeft(endsAt, Date.now())} left` : null;

  return (
    <div className={styles.turn}>
      {over ? (
        !mine && <EndGame opponent={opponent} blocked={blocked} onClaim={onClaim} />
      ) : (
        <span
          role="timer"
          aria-label={
            long
              ? `${long} in ${whose}`
              : `${seconds} ${seconds === 1 ? 'second' : 'seconds'} left in ${whose}`
          }
          className={urgent ? styles.urgent : styles.time}
        >
          {long ?? `${seconds} s`}
        </span>
      )}
      {/* Its text changes only at a limit, so it is read out once. */}
      <p role="status" className={over && mine ? styles.over : styles.spoken}>
        {over && mine && 'Your time is over. You can still play.'}
        {over && !mine && `The time of ${opponent} is over.`}
        {urgent && `Less than ${URGENT_SECONDS} seconds left in ${whose}.`}
      </p>
    </div>
  );
}

function EndGame({ opponent, blocked, onClaim }: Pick<Props, 'opponent' | 'blocked' | 'onClaim'>) {
  const [question, setQuestion] = useState<'closed' | 'open' | 'dismissed'>('closed');

  if (question !== 'open') {
    return (
      <button
        key="offer"
        type="button"
        className={buttons.go}
        disabled={blocked}
        autoFocus={question === 'dismissed'}
        onClick={() => setQuestion('open')}
      >
        End the game
      </button>
    );
  }
  const text = `End the game? You win, because ${opponent} did not play in time.`;
  return (
    <div className={styles.question} role="group" aria-label={text}>
      <p>{text}</p>
      <button
        key="confirm"
        type="button"
        className={buttons.button}
        disabled={blocked}
        onClick={() => {
          onClaim();
          setQuestion('dismissed');
        }}
      >
        End the game
      </button>
      <button
        type="button"
        className={buttons.button}
        autoFocus
        onClick={() => setQuestion('dismissed')}
      >
        Keep waiting
      </button>
    </div>
  );
}
