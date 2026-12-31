import { DurableObject } from 'cloudflare:workers';

import { applyAction, concede, err, newGame } from '@fourfold/engine';
import type { GameEvent, PlayerIndex, Result } from '@fourfold/engine';
import { parseClientMessage } from '@fourfold/protocol';
import type { ClientMessage, ErrorCode, ServerMessage } from '@fourfold/protocol';

import { LIVE_TURN_MS, deadlineAfter, nextAlarm } from './clock.js';
import type { Env } from './env.js';
import { createSeed } from './shuffle.js';
import { type Room, type StoredGame, getGame, getRoom, putGame, putRoom } from './storage.js';
import { messagesFor } from './views.js';

export type InitBody = { playerId: string; name: string };

type Move = Extract<ClientMessage, { type: 'act' | 'resign' | 'claimTimeout' }>;

type Attachment = {
  player: { id: string; name: string };
  seat: PlayerIndex | null;
};

const ERROR_TEXT = {
  'bad-message': 'This message is not supported',
  'not-joined': 'Join the game first',
  'room-full': 'This game already has two players',
  expired: 'This game is over',
  'not-started': 'The game has not started',
  'game-over': 'The game has ended',
  'not-your-turn': 'It is not your turn',
  'wrong-step': 'You cannot do this now',
  'hand-full': 'Your hand is full',
  'unknown-card': 'This card is not available',
  'unknown-tree': 'This tree is not in your row',
  'side-taken': 'This side of the tree is taken',
  'wrong-payment': 'The payment does not match the price',
  'wrong-card-type': 'This card cannot be played like this',
  'cannot-swap': 'You cannot swap your hand',
  'claim-too-early': 'The time of the other player is not over',
  'claim-own-turn': 'It is your turn',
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

function claimTimeout(
  { state, deadline }: StoredGame,
  seat: PlayerIndex,
  now: number,
): ReturnType<typeof concede> | Result<never, 'claim-own-turn' | 'claim-too-early'> {
  if (state.result) {
    return err('game-over');
  }
  if (state.current === seat) {
    return err('claim-own-turn');
  }
  if (deadline === null || now < deadline) {
    return err('claim-too-early');
  }
  return concede(state, state.current, 'timeout');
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
    const room: Room = {
      gameId: this.ctx.id.toString(),
      createdAt,
      seats: [
        { playerId, name, connected: false },
        { playerId: null, name: null, connected: false },
      ],
    };
    await Promise.all([
      putRoom(this.ctx.storage, room),
      this.ctx.storage.setAlarm(nextAlarm(room, null, createdAt)!),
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
    const intent = parsed?.ok === true ? parsed.value : null;
    if (seat === null) {
      if (intent?.type === 'join') {
        await this.ctx.blockConcurrencyWhile(() => this.join(ws, player));
      } else {
        sendError(ws, 'not-joined');
      }
    } else if (intent && intent.type !== 'join' && intent.type !== 'visibility') {
      await this.ctx.blockConcurrencyWhile(() => this.move(ws, seat, intent));
    } else {
      sendError(ws, 'bad-message');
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
      const room = await getRoom(this.ctx.storage);
      const game = await getGame(this.ctx.storage);
      if (room && game) {
        const now = Date.now();
        const due = nextAlarm(room, game, now);
        if (due === null) {
          return;
        }
        if (due > now) {
          await this.ctx.storage.setAlarm(due);
          return;
        }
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
      const now = Date.now();
      room.waitingSince = now;
      await this.ctx.storage.setAlarm(nextAlarm(room, null, now)!);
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
      for (const message of messagesFor(room, game, [], seat)) {
        send(ws, message);
      }
    } else if (new Set(this.joinedSockets().map((joined) => joined.seat)).size === 2) {
      await this.deal(room);
    }
  }

  private async deal(room: Room): Promise<void> {
    const [coin] = crypto.getRandomValues(new Uint8Array(1));
    const now = Date.now();
    const game: StoredGame = {
      state: newGame(createSeed(), coin! % 2 === 0 ? 0 : 1),
      deadline: now + LIVE_TURN_MS,
      startedAt: now,
      movedAt: now,
    };
    await Promise.all([putGame(this.ctx.storage, game), this.ctx.storage.deleteAlarm()]);
    this.broadcast(room, game, []);
  }

  private async move(ws: WebSocket, seat: PlayerIndex, move: Move): Promise<void> {
    const before = await getGame(this.ctx.storage);
    if (!before) {
      sendError(ws, 'not-started');
      return;
    }
    const now = Date.now();
    const applied =
      move.type === 'act'
        ? applyAction(before.state, seat, move.action)
        : move.type === 'resign'
          ? concede(before.state, seat, 'resign')
          : claimTimeout(before, seat, now);
    if (!applied.ok) {
      sendError(ws, applied.error);
      return;
    }
    const { state, events } = applied.value;
    const room = (await getRoom(this.ctx.storage))!;
    const moved: StoredGame = { ...before, state, movedAt: now };
    const after: StoredGame = { ...moved, deadline: deadlineAfter(events, moved, now) };
    const due = nextAlarm(room, after, now);
    await Promise.all([
      putGame(this.ctx.storage, after),
      ...(due === null ? [] : [this.ctx.storage.setAlarm(due)]),
    ]);
    this.broadcast(room, after, events);
  }

  private broadcast(room: Room, game: StoredGame, events: GameEvent[]): void {
    for (const { socket, seat } of this.joinedSockets()) {
      for (const message of messagesFor(room, game, events, seat)) {
        send(socket, message);
      }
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
