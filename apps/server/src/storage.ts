import type { GameEvent, GameState, PlayerIndex } from '@fourfold/engine';
import type { Pace } from '@fourfold/protocol';

import type { Turns } from './summary.js';

export type Seat = {
  playerId: string | null;
  name: string | null;
  connected: boolean;
  version?: string;
};

export type Rematch = {
  votes: [boolean, boolean];
  askedAt: number;
  gameId?: string;
  pendingId?: string;
  retryAt?: number;
  hiddenFrom?: PlayerIndex;
};

export type Room = {
  gameId: string;
  pace: Pace;
  createdAt: number;
  invitedId?: string;
  waitingSince?: number;
  removalFailures?: number;
  starter?: PlayerIndex;
  rematch?: Rematch;
  staleClaims?: { ids: string[]; at: number; attempts: number };
  seats: [Seat, Seat];
};

export type StoredGame = {
  state: GameState;
  deadline: number | null;
  startedAt: number;
  movedAt: number;
  turns: Turns;
  unsaved?: true;
  remindAt?: number;
  rowsRenewedAt?: number;
  rowDue?: { at: number; attempts: number };
};

export const getRoom = async (storage: DurableObjectStorage): Promise<Room | undefined> => {
  const room = await storage.get<Omit<Room, 'pace'> & { pace?: Pace }>('room');
  return room && { ...room, pace: room.pace ?? 'live' };
};

export const putRoom = (storage: DurableObjectStorage, room: Room) => storage.put('room', room);

export const getGame = async (storage: DurableObjectStorage): Promise<StoredGame | undefined> => {
  const game = await storage.get<Omit<StoredGame, 'turns'> & { turns?: Turns }>('game');
  return game && { ...game, turns: game.turns ?? [0, 0] };
};

export const putGame = (storage: DurableObjectStorage, game: StoredGame) =>
  storage.put('game', game);

export type LoggedMove = { seat: PlayerIndex; events: GameEvent[] };

// Not made when the room wakes: a join of a deleted room must leave its storage empty.
function createEventsTable(storage: DurableObjectStorage): void {
  storage.sql.exec(
    'CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, json TEXT NOT NULL)',
  );
}

export function appendEvent(storage: DurableObjectStorage, at: number, move: LoggedMove): void {
  createEventsTable(storage);
  storage.sql.exec('INSERT INTO events (at, json) VALUES (?, ?)', at, JSON.stringify(move));
}

export function listEvents(storage: DurableObjectStorage): LoggedMove[] {
  createEventsTable(storage);
  return storage.sql
    .exec<{ json: string }>('SELECT json FROM events ORDER BY seq')
    .toArray()
    .map(({ json }) => JSON.parse(json) as LoggedMove);
}
