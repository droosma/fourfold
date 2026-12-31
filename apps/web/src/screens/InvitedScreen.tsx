import { useEffect, useState } from 'react';
import { useMyGames, wasMadeHere } from '../data/games';
import buttons from '../ui/Button.module.css';
import { Notice } from './Notice';

type Props = { gameId: string; onHome(): void };

export function InvitedScreen({ gameId, onHome }: Props) {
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
      <button type="button" className={buttons.go} onClick={join}>
        Play
      </button>
    </Notice>
  );
}
