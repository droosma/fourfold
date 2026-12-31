import type { OpenGameItem } from '@fourfold/protocol';
import { useState } from 'react';
import { treeArt } from '../art';
import { BOT_LEVELS, loadLevel, saveLevel } from '../botLevel';
import type { BotLevel } from '../botLevel';
import { useMyGames } from '../data/games';
import { wasSignedIn } from '../data/signedIn';
import buttons from '../ui/Button.module.css';
import styles from './HomeScreen.module.css';

type Props = {
  saved: boolean;
  onStart(level: BotLevel): void;
  onContinue(): void;
  onPlayWithSomeone(): void;
  onOpenGame(gameId: string): void;
  onRules(): void;
  onProfile(): void;
};

const LEVEL_NAMES: Record<BotLevel, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

function titleOf({ opponent, waits }: OpenGameItem): string {
  if (waits === 'link') return 'Waiting for someone';
  return `Game with ${opponent ?? 'a player'}`;
}

function statusOf({ waits, yourTurn, endsAt }: OpenGameItem): string {
  if (waits === 'link') return 'Share the link';
  if (endsAt === null) return 'Not started';
  return yourTurn ? 'Your turn' : 'Their turn';
}

export function HomeScreen({
  saved,
  onStart,
  onContinue,
  onPlayWithSomeone,
  onOpenGame,
  onRules,
  onProfile,
}: Props) {
  const [level, setLevel] = useState(loadLevel);
  const [signedInBefore] = useState(wasSignedIn);
  const games = useMyGames(signedInBefore);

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
        {games.status === 'failed' && <p role="status">Your games did not load.</p>}
        {games.status === 'ready' && games.open.length > 0 && (
          <ul className={styles.games} aria-label="Open games">
            {games.open.map((game) => (
              <li key={game.gameId}>
                <button
                  type="button"
                  className={buttons.button}
                  onClick={() => onOpenGame(game.gameId)}
                >
                  {titleOf(game)}
                  <span>{statusOf(game)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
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
          Play against the bot
        </button>
        {saved && (
          <button type="button" className={buttons.button} onClick={onContinue}>
            Continue
          </button>
        )}
        <button type="button" className={buttons.button} onClick={onPlayWithSomeone}>
          Play with someone
        </button>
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
