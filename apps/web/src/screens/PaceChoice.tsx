import { Pace } from '@fourfold/protocol';
import { useId } from 'react';
import { PACE_LINE, PACE_TEXT } from '../data/relaxed';
import buttons from '../ui/Button.module.css';
import styles from './PaceChoice.module.css';

type Props = { pace?: Pace; disabled?: boolean; onChange(pace: Pace): void };

export function PaceChoice({ pace, disabled, onChange }: Props) {
  const id = useId();
  return (
    <div className={styles.choice} role="group" aria-label="Kind of game">
      {Pace.options.map((option) => (
        <button
          key={option}
          type="button"
          className={`${buttons.button} ${styles.option}`}
          aria-pressed={pace && option === pace}
          disabled={disabled}
          aria-labelledby={`${id}-${option}-title`}
          aria-describedby={`${id}-${option}-line`}
          onClick={() => onChange(option)}
        >
          <span id={`${id}-${option}-title`} className={styles.title}>
            {option === pace && <span aria-hidden="true">✓ </span>}
            {PACE_TEXT[option]}
          </span>
          <span id={`${id}-${option}-line`}>{PACE_LINE[option]}</span>
        </button>
      ))}
    </div>
  );
}
