import type { ErrorCode } from '@fourfold/protocol';
import { useEffect, useState } from 'react';
import { forgetInvite, sentInvite } from '../data/invite';
import { useMyGames } from '../data/games';
import { usePlayer } from '../data/player';
import { closeGameNotifications } from '../data/push';
import { noteOpened } from '../data/search';
import { signInHash } from '../data/signInRoute';
import { useOnlineGame } from '../game/useOnlineGame';
import { InviteOver, InviteWaiting, isInviteEnd, useTakeBack } from './InviteWaiting';
import { Notice } from './Notice';
import { ServerAway } from './ServerAway';
import { TableScreen } from './TableScreen';
import { WaitingScreen } from './WaitingScreen';

type Props = { gameId: string; onHome(): void };

const REFUSALS: Partial<Record<ErrorCode, string>> = {
  'room-full': 'This game already has two players.',
  'too-many-games': 'You have too many open games. Finish one first.',
  expired: 'This game is over and no longer there.',
  'account-deleted': 'Your account was deleted.',
  'invite-declined': 'Your friend declined the invite.',
  'invite-expired': 'The time of the invite is over.',
};
const TAKEN_OVER = 'This game is open in another page.';

export function GameScreen({ gameId, onHome }: Props) {
  const { state, reload } = usePlayer();
  const mustSignIn =
    state.status === 'signed-out' || (state.status === 'signed-in' && !state.player.nameChosen);

  useEffect(() => {
    if (mustSignIn) window.location.replace(signInHash(`#/game/${gameId}`));
  }, [mustSignIn, gameId]);

  if (state.status === 'signed-in' && !mustSignIn) {
    return <OnlineGame gameId={gameId} onHome={onHome} />;
  }
  return (
    <Notice onHome={onHome}>
      {state.status === 'unreachable' ? (
        <ServerAway onRetry={reload} />
      ) : (
        <p role="status">Loading…</p>
      )}
    </Notice>
  );
}

function OnlineGame({ gameId, onHome }: Props) {
  const { state, game } = useOnlineGame(gameId);
  const rematchId = state.rematch?.gameId;
  const [sent] = useState(() => sentInvite(gameId));
  const takeBack = useTakeBack(gameId, onHome);
  const dealt = game !== null;

  useEffect(() => {
    if (dealt) forgetInvite(gameId);
  }, [dealt, gameId]);

  useEffect(() => noteOpened(gameId), [gameId]);

  useEffect(() => {
    const close = () => {
      if (document.visibilityState !== 'hidden') void closeGameNotifications(gameId);
    };
    close();
    document.addEventListener('visibilitychange', close);
    return () => document.removeEventListener('visibilitychange', close);
  }, [gameId]);

  useEffect(() => {
    if (rematchId) window.location.replace(`#/game/${rematchId}`);
  }, [rematchId]);

  const waits =
    !game && state.phase === 'waiting' && state.seat === 0 && state.opponentName === null;
  const { games } = useMyGames(!sent && waits);
  const invited = games?.open.find((open) => open.gameId === gameId)?.invited;
  const friend = sent ?? (invited === undefined ? null : { name: invited, pace: state.pace });
  if (friend && !game && (waits || takeBack.busy)) {
    return (
      <InviteWaiting
        sent={friend}
        endsAt={state.linkEndsAt ?? sent?.endsAt ?? 0}
        takeBack={takeBack}
        onHome={onHome}
      />
    );
  }
  if (sent && !game && isInviteEnd(state.refusal)) {
    return <InviteOver sent={sent} refusal={state.refusal} onHome={onHome} />;
  }
  if (state.phase === 'refused') {
    return (
      <Notice onHome={onHome}>
        <p role="alert">{(state.refusal && REFUSALS[state.refusal]) ?? TAKEN_OVER}</p>
      </Notice>
    );
  }
  if (waits) {
    return (
      <WaitingScreen
        gameId={gameId}
        pace={state.pace}
        linkEndsAt={state.linkEndsAt}
        onHome={onHome}
      />
    );
  }
  if (!game) {
    return (
      <Notice onHome={onHome}>
        <p role="status">
          {state.phase === 'waiting' ? 'Waiting for the other player…' : 'Opening your game…'}
        </p>
      </Notice>
    );
  }
  return <TableScreen game={game} notice={state.error} onHome={onHome} />;
}
