import type { ReactNode } from 'react';
import styles from './PlayerTabs.module.css';

export type TabPlayer = { name: string; trees: number; cards: number; points: number };

type Props = {
  players: readonly TabPlayer[];
  chosen: number;
  onChoose(index: number): void;
  onHome(): void;
  /** Takes the place of the Home button. */
  menu?: ReactNode;
};

const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function PlayerTabs({ players, chosen, onChoose, onHome, menu }: Props) {
  return (
    <nav className={styles.tabs} aria-label="Forests">
      {players.map(({ name, trees, cards, points }, index) => (
        <button
          key={index}
          type="button"
          className={styles.tab}
          aria-pressed={index === chosen}
          aria-label={`${name}, ${counted(trees, 'tree')}, ${counted(cards, 'card')}, ${counted(points, 'point')}`}
          onClick={() => onChoose(index)}
        >
          <span>
            {name}{' '}
            <small>
              {counted(trees, 'tree')}, {counted(cards, 'card')}
            </small>
          </span>{' '}
          <b>{points}</b>
        </button>
      ))}
      {menu ?? (
        <button type="button" className={styles.home} aria-label="Home" onClick={onHome}>
          ⌂
        </button>
      )}
    </nav>
  );
}
