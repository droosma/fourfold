import { eventsFor, viewFor } from '@fourfold/engine';
import type { GameEvent, PlayerIndex } from '@fourfold/engine';
import type { ServerMessage } from '@fourfold/protocol';

import type { Room, StoredGame } from './storage.js';

export function stateFor(
  room: Room,
  game: StoredGame,
  seat: PlayerIndex,
  lastMoves: GameEvent[] = [],
): ServerMessage {
  const [first, second] = room.seats;
  return {
    type: 'state',
    view: viewFor(game.state, seat),
    seats: [
      { name: first.name, connected: first.connected },
      { name: second.name, connected: second.connected },
    ],
    deadline: game.deadline,
    msLeft: game.deadline === null ? null : Math.max(0, game.deadline - Date.now()),
    ...(lastMoves.length > 0 && { lastMoves: eventsFor(lastMoves, seat) }),
  };
}

export function messagesFor(
  room: Room,
  game: StoredGame,
  events: GameEvent[],
  seat: PlayerIndex,
  lastMoves?: GameEvent[],
): ServerMessage[] {
  const messages: ServerMessage[] = [];
  if (events.length > 0) {
    messages.push({ type: 'events', events: eventsFor(events, seat) });
  }
  messages.push(stateFor(room, game, seat, lastMoves));
  const { result } = game.state;
  if (result) {
    messages.push({
      type: 'gameOver',
      result,
      startedAt: game.startedAt,
      endedAt: game.movedAt,
    });
  }
  return messages;
}
