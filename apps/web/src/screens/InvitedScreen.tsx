import type { Pace } from '@fourfold/protocol';
import { useEffect, useState } from 'react';
import { useMyGames, wasMadeHere } from '../data/games';
import { PACE_LINE, PACE_TEXT } from '../data/relaxed';
import buttons from '../ui/Button.module.css';
import { Notice } from './Notice';

type Props = { gameId: string; pace: Pace; onHome(): void };

export function InvitedScreen({ gameId, pace, onHome }: Props) {
  const [madeHere] = useState(() => wasMadeHere(gameId));
  const games = useMyGames(!madeHere);
  const seated =
    madeHere || (games.status === 'ready' && games.open.some((game) => game.gameId === gameId));
  const join = () => window.location.replace(`#/game/${gameId}`);

  useEffect(() => {
    if (seated) window.location.replace(`#/game/${gameId}`);
  }, [seated, gameId]);

  if (seated || games.status === 'loading') {
    return (
      <Notice onHome={onHome}>
        <p role="status">Opening your game…</p>
      </Notice>
    );
  }
  return (
    <Notice title="Fourfold" onHome={onHome} homeLabel="No thanks">
      <p>Someone invites you to a game of Fourfold: a card game for two about a forest.</p>
      <p>
        <strong>{PACE_TEXT[pace]}.</strong> {PACE_LINE[pace]}
      </p>
      <button type="button" className={buttons.go} onClick={join}>
        Play
      </button>
    </Notice>
  );
}
