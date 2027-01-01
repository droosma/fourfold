import { parseLiveSearchMessage } from '@fourfold/protocol';
import type { LiveSearchMessage } from '@fourfold/protocol';
import { wsUrl } from './api';
import { createGameConnection } from './gameConnection';
import { createLiveSocket } from './liveSocket';

export const LIVE_NOBODY_MS = 60_000;

const TICK_MS = 250;
const STARTED_CLOSE_CODE = 1000;

export type Refusal = Extract<LiveSearchMessage, { type: 'refused' }>['code'];

export type LiveSearchState = {
  phase: 'connecting' | 'searching' | 'nobody' | 'matched' | 'refused';
  waitedMs: number;
  gameId?: string;
  code?: Refusal;
};

type Joining = { gameId: string; connection: ReturnType<typeof createGameConnection> };

export function createLiveSearch(open: (url: string) => WebSocket = (url) => new WebSocket(url)) {
  let state: LiveSearchState = { phase: 'connecting', waitedMs: 0 };
  let since: number | null = null;
  let joining: Joining | null = null;
  const listeners = new Set<() => void>();

  function publish(change: Partial<LiveSearchState>): void {
    state = { ...state, ...change, waitedMs: since === null ? 0 : Date.now() - since };
    for (const listener of listeners) listener();
  }

  function leaveGame(): void {
    const left = joining;
    joining = null;
    left?.connection.close();
  }

  function end(): void {
    clearInterval(ticks);
    socket.close();
    leaveGame();
  }

  function matched(gameId: string): void {
    end();
    publish({ phase: 'matched', gameId });
  }

  function join(gameId: string): void {
    if (joining?.gameId === gameId) return publish({ phase: 'searching' });
    leaveGame();
    const connection = createGameConnection(gameId, open);
    joining = { gameId, connection };
    connection.subscribe(() => {
      if (joining?.connection === connection && connection.get().view) matched(gameId);
    });
    publish({ phase: 'searching' });
  }

  function receive(message: LiveSearchMessage): void {
    if (message.type !== 'refused') socket.joined();
    switch (message.type) {
      case 'searching': {
        leaveGame();
        since = Date.now() - message.waitedMs;
        const stillNobody = state.phase === 'nobody' && message.waitedMs >= LIVE_NOBODY_MS;
        publish({ phase: stillNobody ? 'nobody' : 'searching' });
        break;
      }
      case 'nobody':
        publish({ phase: 'nobody' });
        break;
      case 'matched':
        join(message.gameId);
        break;
      case 'refused':
        end();
        publish({ phase: 'refused', code: message.code });
        break;
    }
  }

  const ticks = setInterval(() => {
    if (since !== null) publish({});
  }, TICK_MS);

  const socket = createLiveSocket({
    url: wsUrl('/api/search/live'),
    open,
    opened: () => {},
    message: (data) => {
      const message = parseLiveSearchMessage(data);
      if (message.ok) receive(message.value);
    },
    lost: (code) => {
      if (code === STARTED_CLOSE_CODE && joining) matched(joining.gameId);
      else if (state.phase !== 'nobody') publish({ phase: 'connecting' });
    },
  });

  return {
    get: (): LiveSearchState => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close: end,
  };
}
