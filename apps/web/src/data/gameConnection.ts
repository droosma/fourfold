import type { GameEvent, GameResult, PlayerIndex, PlayerView } from '@fourfold/engine';
import { parseServerMessage } from '@fourfold/protocol';
import type { ClientMessage, ErrorCode, ServerMessage } from '@fourfold/protocol';
import { createLiveSocket } from './liveSocket';

export type ConnectionState = {
  /** `refused` without a `refusal`: another page took over the seat. */
  phase: 'connecting' | 'waiting' | 'playing' | 'over' | 'refused';
  seat: PlayerIndex | null;
  opponentName: string | null;
  opponentConnected: boolean;
  view: PlayerView | null;
  /** The events since the start of your last turn. */
  recent: GameEvent[];
  deadline: number | null;
  result: GameResult | null;
  /** False while there is no seat to send from. */
  online: boolean;
  refusal?: ErrorCode;
};

const REPLACED_CLOSE_CODE = 4000;
const FATAL_ERRORS: readonly ErrorCode[] = ['room-full', 'too-many-games', 'expired'];
const MOVES: ReadonlySet<ClientMessage['type']> = new Set(['act', 'resign', 'claimTimeout']);

function gameUrl(gameId: string): string {
  const url = new URL(`/api/games/${encodeURIComponent(gameId)}`, window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.href;
}

export function createGameConnection(
  gameId: string,
  open: (url: string) => WebSocket = (url) => new WebSocket(url),
) {
  let state: ConnectionState = {
    phase: 'connecting',
    seat: null,
    opponentName: null,
    opponentConnected: false,
    view: null,
    recent: [],
    deadline: null,
    result: null,
    online: false,
  };
  let recent: GameEvent[] = [];
  let rejoining = false;
  let warned = false;
  const listeners = new Set<() => void>();

  function publish(change: Partial<ConnectionState>): void {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  function sendVisibility(hidden: boolean): void {
    socket.send(JSON.stringify({ type: 'visibility', hidden } satisfies ClientMessage));
  }

  function sayVisibility(): void {
    if (state.online) sendVisibility(document.visibilityState === 'hidden');
  }

  function stop(): void {
    document.removeEventListener('visibilitychange', sayVisibility);
    socket.close();
  }

  function receive(message: ServerMessage): void {
    switch (message.type) {
      case 'joined':
        socket.joined();
        /* A new socket counts as visible until it says otherwise. */
        if (document.visibilityState === 'hidden') sendVisibility(true);
        publish({
          phase: state.phase === 'connecting' ? 'waiting' : state.phase,
          seat: message.seat,
          opponentName: message.opponentName,
          online: true,
        });
        break;
      case 'events': {
        socket.answered();
        const { view } = state;
        const newTurn = view !== null && view.current === view.seat && view.step === 'act';
        recent = newTurn ? message.events : [...recent, ...message.events];
        break;
      }
      case 'state': {
        socket.answered();
        const { view, seats, deadline } = message;
        const opponent = seats[view.seat === 0 ? 1 : 0];
        if (rejoining && JSON.stringify(view) !== JSON.stringify(state.view)) recent = [];
        rejoining = false;
        publish({
          phase: view.result ? 'over' : 'playing',
          seat: view.seat,
          opponentName: opponent.name ?? state.opponentName,
          opponentConnected: opponent.connected,
          view,
          recent,
          deadline,
          result: view.result,
        });
        break;
      }
      case 'gameOver':
        socket.answered();
        publish({ phase: 'over', recent, deadline: null, result: message.result });
        break;
      case 'error':
        socket.answered();
        if (FATAL_ERRORS.includes(message.code)) {
          stop();
          if (state.phase === 'over') publish({ online: false });
          else publish({ phase: 'refused', online: false, refusal: message.code });
        }
        break;
    }
  }

  const socket = createLiveSocket({
    url: gameUrl(gameId),
    open,
    opened: (opened) => opened.send(JSON.stringify({ type: 'join' } satisfies ClientMessage)),
    message: (data) => {
      const message = parseServerMessage(data);
      if (message.ok) {
        receive(message.value);
      } else if (!warned) {
        warned = true;
        console.warn(`Ignored a frame of the server: ${message.error}`);
      }
    },
    lost: (code) => {
      rejoining = true;
      if (code === REPLACED_CLOSE_CODE) {
        stop();
        publish({ phase: 'refused', online: false });
      } else if (state.online) {
        publish({ online: false });
      }
    },
  });
  document.addEventListener('visibilitychange', sayVisibility);

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: (): ConnectionState => state,
    send(message: ClientMessage): boolean {
      if (!state.online || !socket.send(JSON.stringify(message))) return false;
      if (MOVES.has(message.type)) socket.moved();
      return true;
    },
    close(): void {
      stop();
      if (state.online) publish({ online: false });
    },
  };
}
