import { useState } from 'react';
import { treeArt } from '../art';
import { BOT_LEVELS, loadLevel, saveLevel } from '../botLevel';
import type { BotLevel } from '../botLevel';
import buttons from '../ui/Button.module.css';
import styles from './HomeScreen.module.css';

type Props = {
  saved: boolean;
  onStart(level: BotLevel): void;
  onContinue(): void;
  onRules(): void;
  onProfile(): void;
};

const LEVEL_NAMES: Record<BotLevel, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

export function HomeScreen({ saved, onStart, onContinue, onRules, onProfile }: Props) {
  const [level, setLevel] = useState(loadLevel);

  const choose = (next: BotLevel) => {
    setLevel(next);
    saveLevel(next);
  };

  return (
    <div className={styles.screen}>
      <header className={styles.hero}>
        <img src={treeArt.hornbeam} alt="" />
        <h1>Fourfold</h1>
      </header>
      <div className={styles.menu}>
        <div className={styles.levels} role="group" aria-label="Bot level">
          {BOT_LEVELS.map((option) => (
            <button
              key={option}
              type="button"
              className={buttons.button}
              aria-pressed={option === level}
              onClick={() => choose(option)}
            >
              {option === level && <span aria-hidden="true">✓ </span>}
              {LEVEL_NAMES[option]}
            </button>
          ))}
        </div>
        <button type="button" className={buttons.go} onClick={() => onStart(level)}>
          Start a game
        </button>
        {saved && (
          <button type="button" className={buttons.button} onClick={onContinue}>
            Continue
          </button>
        )}
        <button type="button" className={buttons.button} onClick={onRules}>
          How to play
        </button>
        <button type="button" className={buttons.button} onClick={onProfile}>
          Profile
        </button>
      </div>
    </div>
  );
}
