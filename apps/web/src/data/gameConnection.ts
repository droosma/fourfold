import type { GameEvent, GameResult, PlayerIndex, PlayerView } from '@fourfold/engine';
import { parseServerMessage } from '@fourfold/protocol';
import type { ClientMessage, ErrorCode, Pace, ServerMessage } from '@fourfold/protocol';
import { wsUrl } from './api';
import { createLiveSocket } from './liveSocket';

type GameOver = Extract<ServerMessage, { type: 'gameOver' }>;

export type RematchState = {
  votes: GameOver['rematchVotes'];
  gameId: string | null;
  refused?: GameOver['rematchRefused'];
};

export type ConnectionState = {
  /** `refused` without a `refusal`: another page took over the seat. */
  phase: 'connecting' | 'waiting' | 'playing' | 'over' | 'refused';
  seat: PlayerIndex | null;
  pace: Pace;
  opponentName: string | null;
  opponentConnected: boolean;
  view: PlayerView | null;
  /** The events since the start of your last turn. When an Anytime game opens, what the other did. */
  recent: GameEvent[];
  deadline: number | null;
  /** The end of the turn on the clock of this device, from the arrival of the state. */
  turnEndsAt: number | null;
  result: GameResult | null;
  rematch: RematchState | null;
  /** The end of the invite link on the clock of this device, while nobody else has a seat. */
  linkEndsAt: number | null;
  /** False while there is no seat to send from. */
  online: boolean;
  /** True from a move until the server answers it. */
  pending: boolean;
  /** Why the last move did not happen. */
  error?: string;
  refusal?: ErrorCode;
};

const REPLACED_CLOSE_CODE = 4000;
const FATAL_ERRORS: readonly ErrorCode[] = [
  'room-full',
  'too-many-games',
  'expired',
  'account-deleted',
  'invite-declined',
  'invite-expired',
];
const MOVES: ReadonlySet<ClientMessage['type']> = new Set(['act', 'resign', 'claimTimeout']);

export const UNCONNECTED: ConnectionState = {
  phase: 'connecting',
  seat: null,
  pace: 'live',
  opponentName: null,
  opponentConnected: false,
  view: null,
  recent: [],
  deadline: null,
  turnEndsAt: null,
  result: null,
  rematch: null,
  linkEndsAt: null,
  online: false,
  pending: false,
};

export function createGameConnection(
  gameId: string,
  open: (url: string) => WebSocket = (url) => new WebSocket(url),
) {
  let state = UNCONNECTED;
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
          pace: message.pace,
          opponentName: message.opponentName,
          linkEndsAt: message.linkMsLeft === undefined ? null : Date.now() + message.linkMsLeft,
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
        const { view, seats, deadline, msLeft } = message;
        const opponent = seats[view.seat === 0 ? 1 : 0];
        const missed = rejoining && JSON.stringify(view) !== JSON.stringify(state.view);
        if (state.view === null || missed) recent = message.lastMoves ?? [];
        rejoining = false;
        /* The server also sends the state when the other player comes or goes. */
        const moved = JSON.stringify(view) !== JSON.stringify(state.view);
        publish({
          ...(moved && { pending: false, error: undefined }),
          phase: view.result ? 'over' : 'playing',
          seat: view.seat,
          opponentName: opponent.name ?? state.opponentName,
          opponentConnected: opponent.connected,
          view,
          recent,
          deadline,
          turnEndsAt: msLeft === null ? null : Date.now() + msLeft,
          result: view.result,
        });
        break;
      }
      case 'gameOver': {
        socket.answered();
        const { rematchVotes: votes, rematchGameId, rematchRefused } = message;
        /* Only the message of the refusal names it. A new request replaces it. */
        const refused =
          rematchRefused ?? (votes.some(Boolean) ? undefined : state.rematch?.refused);
        publish({
          rematch: { votes, gameId: rematchGameId, refused },
          phase: 'over',
          recent,
          deadline: null,
          turnEndsAt: null,
          result: message.result,
          pending: false,
        });
        break;
      }
      case 'error':
        socket.answered();
        if (FATAL_ERRORS.includes(message.code)) {
          stop();
          if (state.phase === 'over') publish({ online: false });
          else publish({ phase: 'refused', online: false, refusal: message.code });
        } else {
          publish({ pending: false, error: message.message });
        }
        break;
    }
  }

  const socket = createLiveSocket({
    url: wsUrl(`/api/games/${encodeURIComponent(gameId)}`),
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
        if (state.phase === 'over') publish({ online: false });
        else publish({ phase: 'refused', online: false });
      } else if (state.online) {
        publish({ online: false, pending: false });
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
      const move = MOVES.has(message.type);
      if (!state.online || (move && state.pending)) return false;
      if (!socket.send(JSON.stringify(message))) return false;
      if (move) {
        socket.moved();
        publish({ pending: true, error: undefined });
      }
      return true;
    },
    close(): void {
      stop();
      if (state.online) publish({ online: false });
    },
  };
}
