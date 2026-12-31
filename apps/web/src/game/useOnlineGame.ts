import type { Action } from '@fourfold/engine';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { createGameConnection, UNCONNECTED } from '../data/gameConnection';
import type { ConnectionState } from '../data/gameConnection';
import { declineRematch } from '../data/rematch';
import type { OnlineTable, TableGame } from '../table/tableGame';

type Connection = ReturnType<typeof createGameConnection>;

const subscribeToNothing = () => () => {};
const unconnected = () => UNCONNECTED;
const NOT_SENT = 'Not connected. Your move was not sent.';

function tableGameOf(
  state: ConnectionState,
  act: TableGame['act'],
  ways: Pick<OnlineTable, 'gameId' | 'claim' | 'resign' | 'askRematch' | 'declineRematch'>,
): TableGame | null {
  const { view, pace, recent, opponentName, turnEndsAt, online, opponentConnected, pending } =
    state;
  const { rematch } = state;
  if (!view) return null;
  return {
    view,
    recent,
    opponent: { name: opponentName ?? 'Opponent', bot: false },
    waiting: !view.result && view.current !== view.seat,
    act,
    online: { pace, turnEndsAt, connected: online, opponentConnected, pending, rematch, ...ways },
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

  const [unsentIn, setUnsentIn] = useState<ConnectionState | null>(null);

  const act = useCallback(
    (action: Action) => {
      if (connection && !connection.send({ type: 'act', action }) && !connection.get().online) {
        setUnsentIn(connection.get());
      }
      return null;
    },
    [connection],
  );
  const resign = useCallback(() => void connection?.send({ type: 'resign' }), [connection]);
  const claim = useCallback(() => void connection?.send({ type: 'claimTimeout' }), [connection]);

  const askRematch = useCallback(() => void connection?.send({ type: 'rematch' }), [connection]);
  const decline = useCallback(() => declineRematch(gameId), [gameId]);

  return {
    state: unsentIn === state ? { ...state, error: NOT_SENT } : state,
    game: tableGameOf(state, act, {
      gameId,
      resign,
      claim,
      askRematch,
      declineRematch: decline,
    }),
    resign,
    claim,
  };
}
