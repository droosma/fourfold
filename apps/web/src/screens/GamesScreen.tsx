import type { FinishedGameItem, OpenGameItem, Outcome } from '@fourfold/protocol';
import { useCallback, useEffect, useState } from 'react';
import { cancelGame, inviteLink, theirTimeIsOver, useMyGames, waitsForYou } from '../data/games';
import { forgetInvite, sentInvite } from '../data/invite';
import { usePlayer } from '../data/player';
import { formatTimeLeft, PACE_TEXT } from '../data/relaxed';
import { canShare, SHARE_OUTCOMES, SHARE_TEXT, shareLink } from '../data/shareLink';
import type { ShareOutcome } from '../data/shareLink';
import { signInHash } from '../data/signInRoute';
import { useClock } from '../data/useClock';
import buttons from '../ui/Button.module.css';
import { useMounted } from '../ui/useMounted';
import styles from './GamesScreen.module.css';
import { REASONS } from './ResultSheet';
import { Searches, useFollowedSearch } from './Searches';
import { ServerAway } from './ServerAway';
import { StopGameSheet } from './StopGameSheet';
import { WaitingRequests } from './WaitingRequests';

const RETURN_TO = '#/games';

const OUTCOME_TEXT: Record<Outcome, string> = {
  won: 'Won against',
  lost: 'Lost against',
  draw: 'Draw with',
};

const endOf = ({ endsAt }: OpenGameItem) => endsAt ?? Number.MAX_SAFE_INTEGER;

/** What waits for you first, and in each part the game with the least time left first. */
const inOrder = (open: OpenGameItem[], now: number) =>
  [...open].sort(
    (a, b) => Number(waitsForYou(b, now)) - Number(waitsForYou(a, now)) || endOf(a) - endOf(b),
  );

function turnText(game: OpenGameItem, now: number): string {
  if (game.yourTurn) return 'Your turn';
  return theirTimeIsOver(game, now) ? 'Time is over' : 'Their turn';
}

function timeText(game: OpenGameItem, now: number): string | null {
  const { endsAt, waits } = game;
  if (endsAt === null) return waits ? null : 'Not started';
  if (theirTimeIsOver(game, now)) return null;
  return endsAt > now ? `${formatTimeLeft(endsAt, now)} left` : 'Time is over';
}

function LinkActions({ game, onChanged }: { game: OpenGameItem; onChanged(): void }) {
  const [outcome, setOutcome] = useState<ShareOutcome | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const keep = useCallback(() => setAsking(false), []);
  const link = inviteLink(game.gameId, game.pace);
  const [sent] = useState(() => sentInvite(game.gameId));
  const invited = game.invited ?? sent?.name;
  const mounted = useMounted();

  async function stop() {
    setAsking(false);
    setBusy(true);
    setFailed(false);
    const result = await cancelGame(game.gameId);
    if (result === 'cancelled' || result === 'gone') forgetInvite(game.gameId);
    if (!mounted.current) return;
    if (result === 'signed-out') window.location.replace(signInHash(RETURN_TO));
    else {
      setBusy(false);
      if (result === 'failed') setFailed(true);
      else onChanged();
    }
  }

  return (
    <>
      <div className={styles.actions}>
        {!invited && (
          <button
            type="button"
            className={buttons.go}
            onClick={() => void shareLink(link, SHARE_TEXT).then(setOutcome)}
          >
            {canShare() ? 'Share the link' : 'Copy the link'}
          </button>
        )}
        <button
          type="button"
          className={buttons.button}
          disabled={busy}
          onClick={() => setAsking(true)}
        >
          {invited ? 'Cancel invite' : 'Cancel game'}
        </button>
      </div>
      <p role="status">{outcome && SHARE_OUTCOMES[outcome]}</p>
      {outcome === 'failed' && <p className={styles.link}>{link}</p>}
      {failed && <p role="alert">Could not cancel. Try again.</p>}
      {asking && (
        <StopGameSheet
          says={invited ? `${invited} can then no longer join.` : undefined}
          onStop={() => void stop()}
          onKeep={keep}
        />
      )}
    </>
  );
}

type OpenProps = { games: OpenGameItem[]; onOpenGame(gameId: string): void; onChanged(): void };

function OpenGames({ games, onOpenGame, onChanged }: OpenProps) {
  const now = Date.now();
  return (
    <section aria-labelledby="open-title">
      <h2 id="open-title">Open</h2>
      <ul>
        {inOrder(games, now).map((game) => (
          <li key={game.gameId}>
            <button type="button" className={styles.row} onClick={() => onOpenGame(game.gameId)}>
              <strong>
                {game.waits
                  ? `Waiting for ${game.invited ?? sentInvite(game.gameId)?.name ?? 'someone'}`
                  : (game.opponent ?? 'Deleted player')}
              </strong>
              {!game.waits && game.endsAt !== null && (
                <span className={waitsForYou(game, now) ? styles.yourTurn : styles.turn}>
                  {turnText(game, now)}
                </span>
              )}
              <small>
                {[PACE_TEXT[game.pace], timeText(game, now)].filter(Boolean).join(' · ')}
              </small>
            </button>
            {game.waits && <LinkActions game={game} onChanged={onChanged} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function detailOf({ pace, reason, outcome, opponent }: FinishedGameItem): string {
  if (reason === 'completed') return PACE_TEXT[pace];
  const loser = outcome === 'won' ? (opponent ?? 'Deleted player') : 'You';
  return `${PACE_TEXT[pace]} · ${loser} ${REASONS[reason]}`;
}

function FinishedGames({ games }: { games: FinishedGameItem[] }) {
  return (
    <section aria-labelledby="finished-title">
      <h2 id="finished-title">Finished</h2>
      <ul>
        {games.map((game) => (
          <li key={game.gameId} className={styles.row}>
            <strong>
              {OUTCOME_TEXT[game.outcome]} {game.opponent ?? 'a deleted player'}
            </strong>
            <span className={styles.score}>
              {game.scores[0]} – {game.scores[1]}
            </span>
            <small>{detailOf(game)}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

type ListProps = { onHome(): void; onOpenGame(gameId: string): void; onSignedOut(): void };

function Games({ onHome, onOpenGame, onSignedOut }: ListProps) {
  const { games, failed, signedOut, reload } = useMyGames();
  const search = useFollowedSearch(games);
  const { waiting, found, missed } = search.followed;
  useClock();
  return (
    <>
      {failed && (
        <>
          <p role="alert">Your games did not load.</p>
          <button type="button" className={buttons.go} onClick={signedOut ? onSignedOut : reload}>
            Try again
          </button>
        </>
      )}
      {!games && !failed && <p role="status">Loading your games…</p>}
      {games &&
        !waiting &&
        !found &&
        !missed &&
        [
          games.open,
          games.finished,
          [...games.rematches, ...games.invites].filter(({ endsAt }) => endsAt > Date.now()),
        ].every(({ length }) => !length) && (
          <>
            <p>No games yet.</p>
            <button type="button" className={buttons.go} onClick={onHome}>
              Play
            </button>
          </>
        )}
      <Searches search={search} returnTo={RETURN_TO} onOpenGame={onOpenGame} onChanged={reload} />
      <WaitingRequests
        invites={games?.invites ?? []}
        rematches={games?.rematches ?? []}
        returnTo={RETURN_TO}
        onOpenGame={onOpenGame}
        onChanged={reload}
      />
      {games && games.open.length > 0 && (
        <OpenGames games={games.open} onOpenGame={onOpenGame} onChanged={reload} />
      )}
      {games && games.finished.length > 0 && <FinishedGames games={games.finished} />}
    </>
  );
}

type Props = { onHome(): void; onOpenGame(gameId: string): void };

export function GamesScreen({ onHome, onOpenGame }: Props) {
  const { state, reload } = usePlayer();
  const signedOut = state.status === 'signed-out';

  useEffect(() => {
    if (signedOut) window.location.replace(signInHash(RETURN_TO));
  }, [signedOut]);

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <button type="button" className={buttons.button} onClick={onHome}>
          Home
        </button>
        <h1>My games</h1>
      </header>
      {state.status === 'loading' && <p role="status">Loading…</p>}
      {state.status === 'unreachable' && <ServerAway onRetry={reload} />}
      {state.status === 'signed-in' && (
        <Games onHome={onHome} onOpenGame={onOpenGame} onSignedOut={reload} />
      )}
    </div>
  );
}
