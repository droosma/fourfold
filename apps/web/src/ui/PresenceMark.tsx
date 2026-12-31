import type { Presence } from '@fourfold/protocol';
import styles from './PresenceMark.module.css';

const MARKS = {
  online: { words: 'Online', dot: styles.online },
  'in-game': { words: 'In a game', dot: styles.inGame },
  away: { words: 'Away', dot: styles.away },
};

export function PresenceMark({ presence }: { presence?: Presence }) {
  const { words, dot } = MARKS[presence ?? 'away'];
  return (
    <span className={styles.mark}>
      <span className={dot} aria-hidden="true" />
      {words}
    </span>
  );
}
