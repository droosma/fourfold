import { DurableObject } from 'cloudflare:workers';

import { newGame, viewFor } from '@fourfold/engine';
import type { PlayerIndex } from '@fourfold/engine';
import { parseClientMessage } from '@fourfold/protocol';
import type { ErrorCode, ServerMessage } from '@fourfold/protocol';

import type { Env } from './env.js';
import { createSeed } from './shuffle.js';
import { type Room, type StoredGame, getGame, getRoom, putGame, putRoom } from './storage.js';

export const JOIN_WAIT_MS = 10 * 60 * 1000;

export type InitBody = { playerId: string; name: string };

type Attachment = {
  player: { id: string; name: string };
  seat: PlayerIndex | null;
};

const ERROR_TEXT = {
  'bad-message': 'This message is not supported',
  'not-joined': 'Join the game first',
  'room-full': 'This game already has two players',
  expired: 'This game is over',
} satisfies Partial<Record<ErrorCode, string>>;

const attachmentOf = (ws: WebSocket) => ws.deserializeAttachment() as Attachment;

const send = (ws: WebSocket, message: ServerMessage) => ws.send(JSON.stringify(message));

const sendError = (ws: WebSocket, code: keyof typeof ERROR_TEXT) =>
  send(ws, { type: 'error', code, message: ERROR_TEXT[code] });

function refuse(ws: WebSocket, code: 'room-full' | 'expired'): void {
  sendError(ws, code);
  ws.close(1008, code);
}

function playerFrom({ headers }: Request): Attachment['player'] {
  return {
    id: headers.get('X-Player-Id')!,
    name: decodeURIComponent(headers.get('X-Player-Name')!),
  };
}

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

export class GameRoom extends DurableObject<Env> {
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ player: playerFrom(request), seat: null } satisfies Attachment);
      return new Response(null, { status: 101, webSocket: client });
    }
    const { playerId, name } = await request.json<InitBody>();
    const createdAt = Date.now();
    await Promise.all([
      putRoom(this.ctx.storage, {
        gameId: this.ctx.id.toString(),
        createdAt,
        seats: [
          { playerId, name, connected: false },
          { playerId: null, name: null, connected: false },
        ],
      }),
      this.ctx.storage.setAlarm(createdAt + JOIN_WAIT_MS),
    ]);
    return new Response(null, { status: 204 });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    // A message in flight when the room closed the socket still arrives, and a send would throw.
    if (ws.readyState !== WebSocket.READY_STATE_OPEN) {
      return;
    }
    const parsed = typeof message === 'string' ? parseClientMessage(message) : null;
    const { player, seat } = attachmentOf(ws);
    const isJoin = parsed?.ok === true && parsed.value.type === 'join';
    if (seat !== null) {
      sendError(ws, 'bad-message');
    } else if (!isJoin) {
      sendError(ws, 'not-joined');
    } else {
      await this.ctx.blockConcurrencyWhile(() => this.join(ws, player));
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.drop(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.drop(ws);
  }

  override async alarm(): Promise<void> {
    await this.ctx.blockConcurrencyWhile(async () => {
      if (await getGame(this.ctx.storage)) {
        return;
      }
      await this.ctx.storage.deleteAll();
      for (const socket of this.ctx.getWebSockets()) {
        if (socket.readyState === WebSocket.READY_STATE_OPEN) {
          refuse(socket, 'expired');
        }
      }
    });
  }

  private async join(ws: WebSocket, player: Attachment['player']): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    if (!room) {
      refuse(ws, 'expired');
      return;
    }
    let seat: PlayerIndex;
    if (room.seats[0].playerId === player.id) {
      seat = 0;
    } else if (room.seats[1].playerId === player.id) {
      seat = 1;
    } else if (room.seats[1].playerId === null) {
      seat = 1;
      room.seats[1] = { playerId: player.id, name: player.name, connected: true };
      room.waitingSince = Date.now();
      await this.ctx.storage.setAlarm(room.waitingSince + JOIN_WAIT_MS);
    } else {
      refuse(ws, 'room-full');
      return;
    }
    room.seats[seat].connected = true;
    await putRoom(this.ctx.storage, room);
    ws.serializeAttachment({ player, seat } satisfies Attachment);
    send(ws, {
      type: 'joined',
      seat,
      gameId: room.gameId,
      opponentName: room.seats[seat === 0 ? 1 : 0].name,
    });
    const game = await getGame(this.ctx.storage);
    if (game) {
      send(ws, stateFor(room, game, seat));
    } else if (new Set(this.joinedSockets().map((joined) => joined.seat)).size === 2) {
      await this.deal(room);
    }
  }

  private async deal(room: Room): Promise<void> {
    const [coin] = crypto.getRandomValues(new Uint8Array(1));
    const game: StoredGame = {
      state: newGame(createSeed(), coin! % 2 === 0 ? 0 : 1),
      deadline: null,
      movedAt: Date.now(),
    };
    await Promise.all([putGame(this.ctx.storage, game), this.ctx.storage.deleteAlarm()]);
    for (const { socket, seat } of this.joinedSockets()) {
      send(socket, stateFor(room, game, seat));
    }
  }

  private async drop(ws: WebSocket): Promise<void> {
    const { seat } = attachmentOf(ws);
    if (seat === null) {
      return;
    }
    await this.ctx.blockConcurrencyWhile(async () => {
      const room = await getRoom(this.ctx.storage);
      const stillThere = this.joinedSockets().some(
        (joined) => joined.socket !== ws && joined.seat === seat,
      );
      if (room && !stillThere) {
        room.seats[seat].connected = false;
        await putRoom(this.ctx.storage, room);
      }
    });
  }

  private joinedSockets(): { socket: WebSocket; seat: PlayerIndex }[] {
    return this.ctx.getWebSockets().flatMap((socket) => {
      const { seat } = attachmentOf(socket);
      return seat !== null && socket.readyState === WebSocket.READY_STATE_OPEN
        ? [{ socket, seat }]
        : [];
    });
  }
}
