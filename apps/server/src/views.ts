import { eventsFor, viewFor } from '@fourfold/engine';
import type { GameEvent, PlayerIndex } from '@fourfold/engine';
import type { ServerMessage } from '@fourfold/protocol';

import type { Room, StoredGame } from './storage.js';

function stateFor(room: Room, game: StoredGame, seat: PlayerIndex): ServerMessage {
  const [first, second] = room.seats;
  return {
    type: 'state',
    view: viewFor(game.state, seat),
    seats: [
      { name: first.name, connected: first.connected },
      { name: second.name, connected: second.connected },
    ],
    deadline: game.deadline,
  };
}

export function messagesFor(
  room: Room,
  _before: StoredGame,
  after: StoredGame,
  events: GameEvent[],
  seat: PlayerIndex,
): ServerMessage[] {
  const messages: ServerMessage[] = [];
  if (events.length > 0) {
    messages.push({ type: 'events', events: eventsFor(events, seat) });
  }
  messages.push(stateFor(room, after, seat));
  const { result } = after.state;
  if (result) {
    messages.push({
      type: 'gameOver',
      result,
      startedAt: after.startedAt,
      endedAt: after.movedAt,
    });
  }
  return messages;
}
