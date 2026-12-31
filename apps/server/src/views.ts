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

export type RematchRefusal = Extract<ServerMessage, { type: 'gameOver' }>['rematchRefused'];

export function gameOverFor(
  { rematch }: Room,
  { state, startedAt, movedAt }: StoredGame,
  seat: PlayerIndex,
  rematchRefused?: RematchRefusal,
): ServerMessage {
  const hidden = rematch?.hiddenFrom === seat && !rematch.votes[seat];
  return {
    type: 'gameOver',
    result: state.result!,
    startedAt,
    endedAt: movedAt,
    rematchVotes: (!hidden && rematch?.votes) || [false, false],
    rematchGameId: rematch?.gameId ?? null,
    ...(rematchRefused && { rematchRefused }),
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
  if (game.state.result) {
    messages.push(gameOverFor(room, game, seat));
  }
  return messages;
}
