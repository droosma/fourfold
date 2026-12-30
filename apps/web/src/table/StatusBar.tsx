import { FLOOR_LIMIT, FROST_CARDS, HAND_LIMIT } from '@fourfold/engine';
import type { PlayerView } from '@fourfold/engine';
import { useEffect, useRef } from 'react';
import { cardCount } from '../cards/texts';
import buttons from '../ui/Button.module.css';
import styles from './StatusBar.module.css';

type Props = {
  view: PlayerView;
  thinking: boolean;
  focusDraw?: boolean;
  onDraw(): void;
  onSwap(): void;
  onResult?(): void;
};

function lineOf({ result, step, hand }: PlayerView, thinking: boolean): string {
  if (result) return 'The game is over';
  if (thinking) return 'The bot is playing…';
  if (step === 'second-draw') return 'Draw 1 more card';
  if (hand.length >= HAND_LIMIT) return 'Hand is full: play a card';
  return 'Draw 2 cards or play 1';
}

function Flake({ hit }: { hit: boolean }) {
  return (
    <svg viewBox="0 0 20 20" className={hit ? styles.hit : undefined} aria-hidden="true">
      <path d="M10 2V18M3 6L17 14M17 6L3 14" />
    </svg>
  );
}

export function StatusBar({ view, thinking, focusDraw, onDraw, onSwap, onResult }: Props) {
  const { result, step, hand, floor, frost, pileCount, canSwap } = view;
  const mine = !result && !thinking;
  const canDraw = mine && hand.length < HAND_LIMIT;
  const line = useRef<HTMLParagraphElement>(null);
  const draw = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (focusDraw) (draw.current?.disabled ? line : draw).current?.focus();
  }, []);

  return (
    <div className={styles.bar}>
      <div className={styles.line}>
        <p ref={line} tabIndex={-1}>
          {lineOf(view, thinking)}
          <small>
            {mine && step === 'second-draw'
              ? 'From the pile or the forest floor'
              : `Forest floor: ${floor.length} of ${FLOOR_LIMIT}`}
          </small>
        </p>
        {mine && canSwap && (
          <button type="button" className={buttons.button} onClick={onSwap}>
            Swap this hand
          </button>
        )}
        {onResult && (
          <button type="button" className={buttons.button} onClick={onResult} autoFocus>
            Show the result
          </button>
        )}
      </div>
      <span
        className={styles.frost}
        role="img"
        aria-label={`${frost} of ${FROST_CARDS} frost cards`}
      >
        {Array.from({ length: FROST_CARDS }, (_, i) => (
          <Flake key={i} hit={i < frost} />
        ))}
      </span>
      <button
        ref={draw}
        type="button"
        className={styles.draw}
        aria-label={`Draw, ${cardCount(pileCount)} left in the pile`}
        disabled={!canDraw}
        onClick={onDraw}
      >
        Draw <span>{pileCount}</span>
      </button>
    </div>
  );
}
