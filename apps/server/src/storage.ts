import type { GameState } from '@fourfold/engine';
import type { Pace } from '@fourfold/protocol';

export type Seat = {
  playerId: string | null;
  name: string | null;
  connected: boolean;
  version?: string;
};

export type Room = {
  gameId: string;
  pace: Pace;
  createdAt: number;
  waitingSince?: number;
  removalFailures?: number;
  seats: [Seat, Seat];
};

export type StoredGame = {
  state: GameState;
  deadline: number | null;
  startedAt: number;
  movedAt: number;
  rowsRenewedAt?: number;
  rowDue?: { at: number; attempts: number };
};

export const getRoom = (storage: DurableObjectStorage) => storage.get<Room>('room');

export const putRoom = (storage: DurableObjectStorage, room: Room) => storage.put('room', room);

export const getGame = (storage: DurableObjectStorage) => storage.get<StoredGame>('game');

export const putGame = (storage: DurableObjectStorage, game: StoredGame) =>
  storage.put('game', game);
