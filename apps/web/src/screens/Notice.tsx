import type { ReactNode } from 'react';
import buttons from '../ui/Button.module.css';
import styles from './GameScreen.module.css';

type Props = { title?: string; children: ReactNode; onHome(): void; homeLabel?: string };

export function Notice({ title = 'Game', children, onHome, homeLabel = 'Home' }: Props) {
  return (
    <div className={styles.screen}>
      <h1>{title}</h1>
      {children}
      <button type="button" className={buttons.button} onClick={onHome}>
        {homeLabel}
      </button>
    </div>
  );
}
