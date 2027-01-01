import type { OpenGameItem } from '@fourfold/protocol';
import { useState } from 'react';
import { treeArt } from '../art';
import { BOT_LEVELS, loadLevel, saveLevel } from '../botLevel';
import type { BotLevel } from '../botLevel';
import { useFriends } from '../data/friends';
import { useMyGames } from '../data/games';
import { sentInvite } from '../data/invite';
import { wasSignedIn } from '../data/signedIn';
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

function titleOf({ gameId, opponent, waits, invited }: OpenGameItem): string {
  if (waits === 'link') return `Waiting for ${invited ?? sentInvite(gameId)?.name ?? 'someone'}`;
  return `Game with ${opponent ?? 'a player'}`;
}

function statusOf({ gameId, waits, invited, yourTurn, endsAt }: OpenGameItem): string {
  if (waits === 'link') return (invited ?? sentInvite(gameId)) ? 'Invite sent' : 'Share the link';
  if (endsAt === null) return 'Not started';
  return yourTurn ? 'Your turn' : 'Their turn';
}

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
  const found = search.followed.found?.gameId;
  const open = (games?.open ?? []).filter((game) => game.gameId !== found);
  const waiting = open.filter((game) => game.yourTurn).length;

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
      <header className={styles.hero}>
        <img src={treeArt.hornbeam} alt="" />
        <h1>Fourfold</h1>
      </header>
      <div className={styles.menu}>
        {failed && wasSignedIn() && <p role="status">Your games did not load.</p>}
        <WaitingRequests
          invites={games?.invites ?? []}
          rematches={games?.rematches ?? []}
          returnTo="#/"
          onOpenGame={onOpenGame}
          onChanged={reload}
        />
        <Searches search={search} returnTo="#/" onOpenGame={onOpenGame} onChanged={loadAgain} />
        {open.length > 0 && (
          <ul className={styles.games} aria-label="Open games">
            {open.map((game) => (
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
        {signedInBefore && (
          <button type="button" className={buttons.button} onClick={onGames}>
            My games
            {waiting > 0 && (
              <span className={styles.waiting}>
                {waiting === 1 ? '1 game waits for you' : `${waiting} games wait for you`}
              </span>
            )}
          </button>
        )}
        {signedInBefore && (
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
        <button type="button" className={buttons.button} onClick={() => setFinding(true)}>
          Find an opponent
        </button>
        <button type="button" className={buttons.button} onClick={onRules}>
          How to play
        </button>
        <button type="button" className={buttons.button} onClick={onProfile}>
          Profile
        </button>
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
