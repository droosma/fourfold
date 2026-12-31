import { useEffect } from 'react';
import buttons from '../ui/Button.module.css';
import { keepFocusInside } from '../ui/keepFocusInside';
import sheet from '../ui/Sheet.module.css';
import styles from './DeleteAccountSheet.module.css';

type Props = { says?: string; onStop(): void; onKeep(): void };

export function StopGameSheet({ says = 'The link will stop working.', onStop, onKeep }: Props) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onKeep();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onKeep]);

  return (
    <div className={sheet.backdrop}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="stop-title"
        className={`${sheet.sheet} ${styles.content}`}
        onKeyDown={(event) => {
          if (event.key === 'Tab') keepFocusInside(event);
        }}
      >
        <h2 id="stop-title">Stop this game?</h2>
        <p>{says}</p>
        <button type="button" className={buttons.button} onClick={onStop}>
          Stop game
        </button>
        <button type="button" className={buttons.go} autoFocus onClick={onKeep}>
          Keep it
        </button>
      </div>
    </div>
  );
}
