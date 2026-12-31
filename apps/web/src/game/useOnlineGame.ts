import type { Action } from '@fourfold/engine';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { createGameConnection, UNCONNECTED } from '../data/gameConnection';
import type { ConnectionState } from '../data/gameConnection';
import type { TableGame } from '../table/tableGame';

type Connection = ReturnType<typeof createGameConnection>;

const subscribeToNothing = () => () => {};
const unconnected = () => UNCONNECTED;

function tableGameOf(state: ConnectionState, act: TableGame['act']): TableGame | null {
  const { view, recent, opponentName } = state;
  if (!view) return null;
  return {
    view,
    recent,
    opponent: { name: opponentName ?? 'Opponent', bot: false },
    waiting: !view.result && view.current !== view.seat,
    act,
  };
}

export function useOnlineGame(gameId: string): {
  state: ConnectionState;
  game: TableGame | null;
  resign(): void;
  claim(): void;
} {
  const [connection, setConnection] = useState<Connection | null>(null);

  useEffect(() => {
    const made = createGameConnection(gameId);
    setConnection(made);
    return () => made.close();
  }, [gameId]);

  const state = useSyncExternalStore(
    connection?.subscribe ?? subscribeToNothing,
    connection?.get ?? unconnected,
  );

  const act = useCallback(
    (action: Action) => {
      connection?.send({ type: 'act', action });
      return null;
    },
    [connection],
  );
  const resign = useCallback(() => void connection?.send({ type: 'resign' }), [connection]);
  const claim = useCallback(() => void connection?.send({ type: 'claimTimeout' }), [connection]);

  return { state, game: tableGameOf(state, act), resign, claim };
}
