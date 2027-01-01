import { useState } from 'react';
import { treeArt } from '../art';
import { BOT_LEVELS, loadLevel, saveLevel } from '../botLevel';
import type { BotLevel } from '../botLevel';
import { useFriends } from '../data/friends';
import { useMyGames, waitsForYou } from '../data/games';
import { wasSignedIn } from '../data/signedIn';
import { useClock } from '../data/useClock';
import buttons from '../ui/Button.module.css';
import { FindOpponent } from './FindOpponent';
import styles from './HomeScreen.module.css';
import { Searches, useFollowedSearch } from './Searches';
import { WaitingRequests } from './WaitingRequests';

type Props = {
  saved: boolean;
  onStart(level: BotLevel): void;
  onContinue(): void;
  onPlayWithSomeone(): void;
  onSearchLive(): void;
  onOpenGame(gameId: string): void;
  onGames(): void;
  onFriends(): void;
  onRules(): void;
  onProfile(): void;
};

const LEVEL_NAMES: Record<BotLevel, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

export function HomeScreen({
  saved,
  onStart,
  onContinue,
  onPlayWithSomeone,
  onSearchLive,
  onOpenGame,
  onGames,
  onFriends,
  onRules,
  onProfile,
}: Props) {
  const [level, setLevel] = useState(loadLevel);
  const [signedInBefore, setSignedInBefore] = useState(wasSignedIn);
  const [finding, setFinding] = useState(false);
  const { games, failed, reload } = useMyGames(signedInBefore);
  const { requests } = useFriends(signedInBefore);
  const search = useFollowedSearch(games);
  const { waiting, found, missed } = search.followed;
  const invites = games?.invites ?? [];
  const rematches = games?.rematches ?? [];
  useClock();
  const now = Date.now();
  const mine = (games?.open ?? []).filter(
    (game) => waitsForYou(game, now) && game.gameId !== found?.gameId,
  );
  const waits =
    invites.length + rematches.length + mine.length + requests.length > 0 ||
    Boolean(waiting || found || missed);

  const choose = (next: BotLevel) => {
    setLevel(next);
    saveLevel(next);
  };

  const loadAgain = () => {
    setSignedInBefore(wasSignedIn());
    reload();
  };

  return (
    <div className={styles.screen}>
      <header className={waits ? `${styles.hero} ${styles.small}` : styles.hero}>
        <img src={treeArt.hornbeam} alt="" />
        <h1>Fourfold</h1>
      </header>
      <div className={styles.menu}>
        {failed && wasSignedIn() && <p role="status">Your games did not load.</p>}
        <WaitingRequests
          invites={invites}
          rematches={rematches}
          returnTo="#/"
          onOpenGame={onOpenGame}
          onChanged={reload}
        />
        <Searches search={search} returnTo="#/" onOpenGame={onOpenGame} onChanged={loadAgain} />
        {mine.length > 0 && (
          <ul className={styles.games} aria-label="Games that wait for you">
            {mine.map((game) => (
              <li key={game.gameId}>
                <button
                  type="button"
                  className={buttons.button}
                  onClick={() => onOpenGame(game.gameId)}
                >
                  {`Game with ${game.opponent ?? 'a player'}`}
                  <span>{game.yourTurn ? 'Your turn' : 'Time is over'}</span>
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
        <div className={styles.pair}>
          <button type="button" className={buttons.button} onClick={onPlayWithSomeone}>
            Play with someone
          </button>
          <button type="button" className={buttons.button} onClick={() => setFinding(true)}>
            Find an opponent
          </button>
        </div>
        {signedInBefore && (
          <div className={styles.pair}>
            <button type="button" className={buttons.button} onClick={onGames}>
              My games
              {mine.length > 0 && (
                <span className={styles.waiting}>
                  {mine.length === 1 ? '1 game waits for you' : `${mine.length} games wait for you`}
                </span>
              )}
            </button>
            <button type="button" className={buttons.button} onClick={onFriends}>
              Friends
              {requests.length > 0 && (
                <span className={styles.waiting}>
                  {requests.length === 1
                    ? '1 request waits for you'
                    : `${requests.length} requests wait for you`}
                </span>
              )}
            </button>
          </div>
        )}
        <div className={styles.pair}>
          <button type="button" className={buttons.button} onClick={onRules}>
            How to play
          </button>
          <button type="button" className={buttons.button} onClick={onProfile}>
            Profile
          </button>
        </div>
      </div>
      {finding && (
        <FindOpponent
          onOpenGame={onOpenGame}
          onSearchLive={onSearchLive}
          onWaiting={() => {
            setFinding(false);
            loadAgain();
          }}
          onFailed={loadAgain}
          onClose={() => setFinding(false)}
        />
      )}
    </div>
  );
}
