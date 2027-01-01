import { DurableObject } from 'cloudflare:workers';

import { applyAction, concede, err, newGame, ok } from '@fourfold/engine';
import type { GameEvent, PlayerIndex, Result } from '@fourfold/engine';
import { parseClientMessage } from '@fourfold/protocol';
import type { ClientMessage, ErrorCode, Pace, ServerMessage } from '@fourfold/protocol';

import { hasBlocked } from './blocks.js';
import {
  JOIN_CHECK_KEPT_MS,
  LIVE_TURN_MS,
  MAX_REMOVALS,
  REMATCH_RETRY_MS,
  deadlineAfter,
  idleGameMs,
  inviteEndsAt,
  nextAlarm,
  relaxedLinkWaits,
  roomEndsAt,
  rowRetryDelay,
  turnMs,
  voteEndsAt,
  withReminder,
} from './clock.js';
import type { Env } from './env.js';
import { removeGameInvite } from './gameInvites.js';
import { finishedGame, saveGame } from './games.js';
import { RENEW_AFTER_MS, claimOpenGame, followOpenGame, removeOpenGame } from './openGames.js';
import { answerPings } from './pings.js';
import { type Player, getPlayer } from './players.js';
import { type Notice, notify } from './push.js';
import { putRematchInvite, removeRematchInvite } from './rematchInvites.js';
import { createSeed } from './shuffle.js';
import {
  type Room,
  type StoredGame,
  appendEvent,
  getGame,
  getRoom,
  listEvents,
  putGame,
  putRoom,
} from './storage.js';
import { turnsAfter } from './summary.js';
import { type RematchRefusal, gameOverFor, messagesFor, stateFor } from './views.js';

const JOIN_CHECK = 'joinCheck';

export type InitBody = {
  playerId: string;
  name: string;
  pace: Pace;
  invite?: { playerId: string; askedAt: number };
  second?: { playerId: string; name: string; starter?: PlayerIndex };
  /** The players who see that the game starts, so they need no notification. */
  present?: string[];
};

export type EndInviteBody = { playerId: string };

export type AcceptInviteBody = { playerId: string; name: string };

export type OpponentBody = { playerId: string };

export type PlayingBody = { playerId: string };

export type TakeBackVoteBody = { playerId: string };

export type JoinCheck = { started: boolean; joined: string[] };

export type AnswerRematchBody = { playerId: string; accept: boolean };

type Move = Extract<ClientMessage, { type: 'act' | 'resign' | 'claimTimeout' }>;

type Attachment = {
  player: { id: string; name: string };
  seat: PlayerIndex | null;
  hidden?: boolean;
};

const REPLACED_CLOSE_CODE = 4000;

const ERROR_TEXT = {
  'bad-message': 'This message is not supported',
  'not-joined': 'Join the game first',
  'room-full': 'This game already has two players',
  'too-many-games': 'You have too many open games',
  unavailable: 'Try again in a moment',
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
  'account-deleted': 'This account was deleted',
  'invite-declined': 'Your friend declined the invite',
  'invite-expired': 'The time of the invite is over',
} satisfies Partial<Record<ErrorCode, string>>;

const otherSeat = (seat: PlayerIndex): PlayerIndex => (seat === 0 ? 1 : 0);

const noRematch = () => Response.json({ error: 'no-rematch' }, { status: 404 });

const invitePending = ({ invitedId, seats }: Room) =>
  invitedId !== undefined && seats[1].playerId === null;

const inviteOver = (room: Room, now: number) =>
  invitePending(room) && inviteEndsAt(room.pace, room.createdAt) <= now;

const attachmentOf = (ws: WebSocket) => ws.deserializeAttachment() as Attachment;

const send = (ws: WebSocket, message: ServerMessage) => ws.send(JSON.stringify(message));

const sendError = (ws: WebSocket, code: keyof typeof ERROR_TEXT) =>
  send(ws, { type: 'error', code, message: ERROR_TEXT[code] });

type Ending = 'expired' | 'invite-declined' | 'invite-expired';

function refuse(
  ws: WebSocket,
  code: Ending | 'room-full' | 'too-many-games' | 'account-deleted',
): void {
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

export function movesSince(storage: DurableObjectStorage, seat: PlayerIndex): GameEvent[] {
  const since: GameEvent[] = [];
  for (const move of listEvents(storage).reverse()) {
    if (move.seat !== seat) {
      since.unshift(...move.events);
    } else if (
      move.events.some(
        (event) =>
          event.type === 'gameEnded' || (event.type === 'turnEnded' && event.player === seat),
      )
    ) {
      break;
    }
  }
  return since;
}

export class GameRoom extends DurableObject<Env> {
  private unlisted = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    answerPings(ctx);
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ player: playerFrom(request), seat: null } satisfies Attachment);
      return new Response(null, { status: 101, webSocket: client });
    }
    const { pathname } = new URL(request.url);
    if (pathname === '/opponent') {
      return this.opponentOf(await request.json<OpponentBody>());
    }
    if (pathname === '/playing') {
      return this.playing(await request.json<PlayingBody>());
    }
    if (pathname === '/status') {
      const found = await getRoom(this.ctx.storage);
      return new Response(null, { status: found && !found.removalFailures ? 204 : 404 });
    }
    if (pathname === '/abandon') {
      await this.ctx.blockConcurrencyWhile(() => this.abandon());
      return new Response(null, { status: 204 });
    }
    if (pathname === '/join-check') {
      return this.ctx.blockConcurrencyWhile(() => this.joinCheck());
    }
    if (pathname === '/end-invite') {
      const { playerId } = await request.json<EndInviteBody>();
      const status = await this.ctx.blockConcurrencyWhile(() => this.endInvite(playerId));
      return new Response(null, { status });
    }
    if (pathname === '/accept-invite') {
      const body = await request.json<AcceptInviteBody>();
      const response = await this.ctx.blockConcurrencyWhile(() => this.acceptInvite(body));
      await this.followChange();
      return response;
    }
    if (pathname === '/take-back-vote') {
      const body = await request.json<TakeBackVoteBody>();
      await this.ctx.blockConcurrencyWhile(() => this.takeBackVote(body));
      return new Response(null, { status: 204 });
    }
    if (pathname === '/rematch') {
      const body = await request.json<AnswerRematchBody>();
      return this.ctx.blockConcurrencyWhile(() => this.answerRematch(body));
    }
    const { playerId, name, pace, invite, second, present } = await request.json<InitBody>();
    const createdAt = invite?.askedAt ?? Date.now();
    const room: Room = {
      gameId: this.ctx.id.toString(),
      pace,
      createdAt,
      ...(invite && { invitedId: invite.playerId }),
      seats: [
        { playerId, name, connected: false },
        second
          ? { playerId: second.playerId, name: second.name, connected: false }
          : { playerId: null, name: null, connected: false },
      ],
      ...(second?.starter !== undefined && { starter: second.starter }),
    };
    await Promise.all([
      putRoom(this.ctx.storage, room),
      this.ctx.storage.setAlarm(nextAlarm(room, null, createdAt)),
    ]);
    if (second && pace === 'relaxed') {
      await this.ctx.blockConcurrencyWhile(() => this.deal(room, present));
      await this.followChange();
    }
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
        await this.followChange();
      } else {
        sendError(ws, 'not-joined');
      }
    } else if (intent?.type === 'visibility') {
      ws.serializeAttachment({ player, seat, hidden: intent.hidden } satisfies Attachment);
    } else if (intent?.type === 'rematch') {
      await this.ctx.blockConcurrencyWhile(() => this.vote(ws, seat));
    } else if (intent && intent.type !== 'join') {
      await this.ctx.blockConcurrencyWhile(() => this.move(ws, seat, intent));
      await this.followChange();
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
      if (room) {
        const now = Date.now();
        let game = (await getGame(this.ctx.storage)) ?? null;
        if (game?.state.result) {
          await this.followRematch(room, game, now);
        }
        await this.retryStaleClaims(room, now);
        if (!room.removalFailures && roomEndsAt(room, game) > now) {
          game = game && (await this.remind(room, game, now));
          if (game?.rowDue && game.rowDue.at <= now) {
            this.unlisted = true;
          } else {
            await this.ctx.storage.setAlarm(nextAlarm(room, game, now));
          }
          return;
        }
      }
      await this.expire(room && inviteOver(room, Date.now()) ? 'invite-expired' : 'expired');
    });
    await this.followChange();
  }

  private async opponentOf({ playerId }: OpponentBody): Promise<Response> {
    const room = await getRoom(this.ctx.storage);
    const seat = ([0, 1] as const).find((index) => room?.seats[index].playerId === playerId);
    if (seat === undefined || !(await getGame(this.ctx.storage))) {
      return new Response(null, { status: 404 });
    }
    return Response.json({ opponentId: room!.seats[otherSeat(seat)].playerId });
  }

  private async playing({ playerId }: PlayingBody): Promise<Response> {
    const room = await getRoom(this.ctx.storage);
    const game = await getGame(this.ctx.storage);
    const there =
      room?.pace === 'live' &&
      game?.state.result === null &&
      this.joinedSockets().some(({ seat }) => room.seats[seat].playerId === playerId);
    return new Response(null, { status: there ? 204 : 404 });
  }

  private async abandon(): Promise<void> {
    await this.ctx.storage.deleteAll();
    this.turnAway('expired');
  }

  private async joinCheck(): Promise<Response> {
    const kept = await this.ctx.storage.get<JoinCheck>(JOIN_CHECK);
    if (kept) {
      return Response.json(kept);
    }
    const room = await getRoom(this.ctx.storage);
    const started = (await getGame(this.ctx.storage)) !== undefined;
    const joined = (room?.seats ?? []).flatMap(({ playerId, version }) =>
      playerId !== null && version !== undefined ? [playerId] : [],
    );
    const check: JoinCheck = { started, joined };
    if (room && !started) {
      await this.expire();
      // The reply can be lost, and the next check finds no room.
      if (!(await getRoom(this.ctx.storage))) {
        await Promise.all([
          this.ctx.storage.put(JOIN_CHECK, check),
          this.ctx.storage.setAlarm(Date.now() + JOIN_CHECK_KEPT_MS),
        ]);
      }
    }
    return Response.json(check);
  }

  private async endInvite(playerId: string): Promise<204 | 404 | 409> {
    await this.settle();
    const room = await getRoom(this.ctx.storage);
    if (!room || room.removalFailures) {
      return 404;
    }
    const declined = invitePending(room) && room.invitedId === playerId;
    if (!declined && !room.seats.some((seat) => seat.playerId === playerId)) {
      return 404;
    }
    if (room.seats[1].playerId !== null) {
      return 409;
    }
    await this.expire(declined ? 'invite-declined' : 'expired');
    return 204;
  }

  private async acceptInvite({ playerId, name }: AcceptInviteBody): Promise<Response> {
    await this.settle();
    const room = await getRoom(this.ctx.storage);
    if (!room || room.removalFailures || room.pace !== 'relaxed' || room.invitedId !== playerId) {
      return new Response('Not found', { status: 404 });
    }
    const accepted = () => Response.json({ gameId: room.gameId });
    if (!invitePending(room)) {
      return accepted();
    }
    const refused = await this.claimPlace(room, playerId);
    if (refused) {
      const status = { 'account-deleted': 404, 'too-many-games': 409, unavailable: 503 }[refused];
      return Response.json({ error: refused }, { status });
    }
    room.seats[1] = { playerId, name, connected: false };
    room.waitingSince = Date.now();
    await putRoom(this.ctx.storage, room);
    await this.deal(room, [playerId]);
    await this.forgetGameInvite(room.gameId);
    return accepted();
  }

  private async expire(code: Ending = 'expired'): Promise<void> {
    try {
      const gameId = this.ctx.id.toString();
      await removeOpenGame(this.env.DB, gameId);
      const room = await getRoom(this.ctx.storage);
      for (const staleId of room?.staleClaims?.ids ?? []) {
        await removeOpenGame(this.env.DB, staleId);
      }
      if (room?.invitedId !== undefined) {
        await removeGameInvite(this.env.DB, gameId);
      }
      await this.ctx.storage.deleteAll();
    } catch (error) {
      console.error('could not remove the open game', error);
      await this.retryRemoval();
    }
    this.turnAway(code);
  }

  private async retryRemoval(): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    const removalFailures = (room?.removalFailures ?? 0) + 1;
    if (!room || removalFailures >= MAX_REMOVALS) {
      await this.ctx.storage.deleteAll();
      return;
    }
    await Promise.all([
      putRoom(this.ctx.storage, { ...room, removalFailures }),
      this.ctx.storage.setAlarm(Date.now() + rowRetryDelay(removalFailures)),
    ]);
  }

  private turnAway(code: Ending): void {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState === WebSocket.READY_STATE_OPEN) {
        refuse(socket, code);
      }
    }
  }

  // The alarm can be late, and a deploy can close a socket without `webSocketClose`.
  private async settle(): Promise<void> {
    const game = await getGame(this.ctx.storage);
    const room = await getRoom(this.ctx.storage);
    if (!room || room.removalFailures) {
      return;
    }
    const over = game
      ? !game.state.result && game.movedAt + idleGameMs(room.pace) <= Date.now()
      : relaxedLinkWaits(room) && roomEndsAt(room, null) <= Date.now();
    if (inviteOver(room, Date.now())) {
      await this.expire('invite-expired');
      return;
    }
    if (over) {
      await this.expire();
      return;
    }
    if (!game) {
      return;
    }
    const open = new Set(this.joinedSockets().map(({ seat }) => seat));
    for (const seat of [0, 1] as const) {
      if (!open.has(seat) && room.seats[seat].version !== this.env.CF_VERSION.id) {
        await this.disconnect(seat);
      }
    }
  }

  private async join(ws: WebSocket, player: Attachment['player']): Promise<void> {
    await this.settle();
    const room = await getRoom(this.ctx.storage);
    if (!room || room.removalFailures) {
      // `settle` turns every socket away when it expires the room.
      if (ws.readyState === WebSocket.READY_STATE_OPEN) {
        refuse(ws, 'expired');
      }
      return;
    }
    let seat: PlayerIndex;
    let newSeat = false;
    if (room.seats[0].playerId === player.id) {
      seat = 0;
    } else if (room.seats[1].playerId === player.id) {
      seat = 1;
    } else if (room.seats[1].playerId === null && (room.invitedId ?? player.id) === player.id) {
      if (!(await this.takePlace(ws, room, player.id))) {
        return;
      }
      seat = 1;
      room.seats[1] = { playerId: player.id, name: player.name, connected: true };
      const now = Date.now();
      room.waitingSince = now;
      await this.ctx.storage.setAlarm(nextAlarm(room, null, now));
      newSeat = true;
    } else {
      refuse(ws, 'room-full');
      return;
    }
    const returning = !room.seats[seat].connected;
    room.seats[seat].connected = true;
    room.seats[seat].version = this.env.CF_VERSION.id;
    await putRoom(this.ctx.storage, room);
    if (newSeat && room.invitedId !== undefined) {
      await this.forgetGameInvite(room.gameId);
    }
    this.replaceSockets(seat);
    ws.serializeAttachment({ player, seat } satisfies Attachment);
    send(ws, {
      type: 'joined',
      seat,
      gameId: room.gameId,
      pace: room.pace,
      opponentName: room.seats[seat === 0 ? 1 : 0].name,
      ...(room.seats[1].playerId === null && {
        linkMsLeft: Math.max(0, roomEndsAt(room, null) - Date.now()),
      }),
    });
    const game = await getGame(this.ctx.storage);
    if (game) {
      const cleared = game.state.result !== null && (await this.forgetExpiredRematch(room));
      await this.hideBlockedVote(room);
      const moves = room.pace === 'relaxed' ? movesSince(this.ctx.storage, seat) : [];
      for (const message of messagesFor(room, game, [], seat, moves)) {
        send(ws, message);
      }
      if (returning) {
        this.showSeats(room, game, seat);
      }
      if (cleared) {
        this.sendResult(room, game, undefined, seat);
      }
      const { rematch } = room;
      if (rematch?.votes[0] && rematch.votes[1] && rematch.gameId === undefined) {
        await this.openRematch(room, game);
      }
    } else if (this.readyToDeal(room)) {
      await this.deal(room);
    }
  }

  private readyToDeal({ pace, seats }: Room): boolean {
    if (pace === 'relaxed') {
      return seats[1].playerId !== null;
    }
    return new Set(this.joinedSockets().map(({ seat }) => seat)).size === 2;
  }

  private async claimPlace(
    { gameId, pace }: Room,
    playerId: string,
  ): Promise<'account-deleted' | 'too-many-games' | 'unavailable' | null> {
    try {
      if (!(await getPlayer(this.env.DB, playerId))) {
        return 'account-deleted';
      }
      const claimed = await claimOpenGame(this.env.DB, gameId, playerId, Date.now(), pace);
      return claimed ? null : 'too-many-games';
    } catch (error) {
      console.error('could not add the open game', error);
      return 'unavailable';
    }
  }

  private async takePlace(ws: WebSocket, room: Room, playerId: string): Promise<boolean> {
    const refused = await this.claimPlace(room, playerId);
    if (refused === 'unavailable') {
      sendError(ws, 'unavailable');
      ws.close(1011, 'unavailable');
    } else if (refused) {
      refuse(ws, refused);
    }
    return refused === null;
  }

  private async followChange(): Promise<void> {
    if (this.unlisted) {
      this.unlisted = false;
      await this.followRows();
    }
  }

  // D1 is not awaited inside `blockConcurrencyWhile`, so that it cannot hold back the game.
  private async followRows(): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    const game = await getGame(this.ctx.storage);
    if (!room || !game || room.removalFailures) {
      return;
    }
    const { movedAt, deadline } = game;
    let written = true;
    try {
      const finished = finishedGame(room, game);
      if (finished) {
        await removeOpenGame(this.env.DB, room.gameId);
        await saveGame(this.env.DB, finished);
      } else {
        await followOpenGame(this.env.DB, room.gameId, {
          movedAt,
          turnOf: room.seats[game.state.current].playerId!,
          endsAt: deadline,
        });
      }
    } catch (error) {
      written = false;
      console.error('could not follow the game', room.gameId, error);
    }
    await this.ctx.blockConcurrencyWhile(async () => {
      const current = await getGame(this.ctx.storage);
      const latest = await getRoom(this.ctx.storage);
      if (!current || !latest || latest.removalFailures) {
        return;
      }
      const next = { ...current };
      if (!written) {
        const attempts = (current.rowDue?.attempts ?? 0) + 1;
        next.rowDue = { at: Date.now() + rowRetryDelay(attempts), attempts };
      } else if (current.movedAt === movedAt && current.deadline === deadline) {
        delete next.rowDue;
        delete next.unsaved;
        if (movedAt - (current.rowsRenewedAt ?? current.startedAt) >= RENEW_AFTER_MS) {
          next.rowsRenewedAt = movedAt;
        }
      }
      if (next.rowDue === current.rowDue && next.rowsRenewedAt === current.rowsRenewedAt) {
        return;
      }
      await Promise.all([
        putGame(this.ctx.storage, next),
        this.ctx.storage.setAlarm(nextAlarm(latest, next, Date.now())),
      ]);
    });
  }

  private async deal(room: Room, present: string[] = []): Promise<void> {
    const [coin] = crypto.getRandomValues(new Uint8Array(1));
    const now = Date.now();
    const game = withReminder(
      {
        state: newGame(createSeed(), room.starter ?? (coin! % 2 === 0 ? 0 : 1)),
        deadline: now + turnMs(room.pace),
        startedAt: now,
        movedAt: now,
        turns: [0, 0],
      },
      room.pace,
    );
    await Promise.all([
      putGame(this.ctx.storage, game),
      this.ctx.storage.setAlarm(nextAlarm(room, game, now)),
    ]);
    this.unlisted = true;
    this.broadcast(room, game, []);
    this.tellTurn(room, game, { present });
  }

  private tellTurn(
    room: Room,
    { state }: StoredGame,
    { kind = 'turn', present = [] }: { kind?: 'turn' | 'reminder'; present?: string[] },
  ): void {
    const { playerId } = room.seats[state.current];
    const from = room.seats[otherSeat(state.current)].name;
    if (room.pace !== 'relaxed' || state.result || playerId === null || from === null) {
      return;
    }
    if (!present.includes(playerId) && !this.sees(state.current)) {
      this.tell(playerId, { kind, from, gameId: room.gameId, pace: room.pace });
    }
  }

  private async remind(room: Room, game: StoredGame, now: number): Promise<StoredGame> {
    if (game.remindAt === undefined || game.remindAt > now) {
      return game;
    }
    const reminded = { ...game };
    delete reminded.remindAt;
    await putGame(this.ctx.storage, reminded);
    if (reminded.deadline !== null && now < reminded.deadline) {
      this.tellTurn(room, reminded, { kind: 'reminder' });
    }
    return reminded;
  }

  private tell(playerId: string, notice: Notice): void {
    this.ctx.waitUntil(notify(this.env, playerId, notice));
  }

  private sees(seat: PlayerIndex): boolean {
    return this.joinedSockets().some(
      (joined) => joined.seat === seat && !attachmentOf(joined.socket).hidden,
    );
  }

  private async move(ws: WebSocket, seat: PlayerIndex, move: Move): Promise<void> {
    await this.settle();
    // `settle` closes the socket when it expires the room.
    if (ws.readyState !== WebSocket.READY_STATE_OPEN) {
      return;
    }
    if ((await getRoom(this.ctx.storage))?.removalFailures) {
      refuse(ws, 'expired');
      return;
    }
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
    const turns = turnsAfter(before.turns, state, events);
    const moved: StoredGame = { ...before, state, movedAt: now, turns };
    const deadline = deadlineAfter(events, moved, now, room.pace);
    const timed: StoredGame = { ...moved, deadline };
    const renewed = deadline === null || deadline === now + turnMs(room.pace);
    const after = renewed ? withReminder(timed, room.pace) : timed;
    if (state.result) {
      // The alarm saves the game when the room restarts before it is saved.
      after.unsaved = true;
      after.rowDue = { at: now + rowRetryDelay(1), attempts: 0 };
    }
    if (room.pace === 'relaxed') {
      appendEvent(this.ctx.storage, now, { seat, events });
    }
    await Promise.all([
      putGame(this.ctx.storage, after),
      this.ctx.storage.setAlarm(nextAlarm(room, after, now)),
    ]);
    this.unlisted ||=
      state.result !== null ||
      after.rowDue !== undefined ||
      after.deadline !== before.deadline ||
      state.current !== before.state.current ||
      now - (before.rowsRenewedAt ?? before.startedAt) >= RENEW_AFTER_MS;
    this.broadcast(room, after, events);
    if (state.current !== before.state.current) {
      this.tellTurn(room, after, {});
    }
  }

  private async vote(ws: WebSocket, seat: PlayerIndex): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    if (!room || room.removalFailures) {
      refuse(ws, 'expired');
      return;
    }
    const game = await getGame(this.ctx.storage);
    if (!game?.state.result) {
      sendError(ws, game ? 'wrong-step' : 'not-started');
      return;
    }
    await this.forgetExpiredRematch(room);
    if (room.rematch?.gameId !== undefined) {
      send(ws, gameOverFor(room, game, seat));
      return;
    }
    const votes = room.rematch?.votes ?? [false, false];
    const repeated = votes[seat];
    votes[seat] = true;
    room.rematch = { ...room.rematch, votes, askedAt: room.rematch?.askedAt ?? Date.now() };
    if (votes[0] && votes[1]) {
      await this.openRematch(room, game);
      return;
    }
    if (repeated) {
      return;
    }
    const asked = otherSeat(seat);
    if (await this.isGone(room.seats[asked].playerId!)) {
      delete room.rematch;
      await putRoom(this.ctx.storage, room);
      this.sendResult(room, game, { reason: 'player-gone', seat: asked });
      return;
    }
    if (await this.ignores(room, asked, seat)) {
      room.rematch.hiddenFrom = asked;
    }
    await this.storeRematch(room, game);
    this.sendResult(room, game);
    await this.showRequest(room, seat);
    if (room.rematch.hiddenFrom !== asked && !this.sees(asked)) {
      const { gameId, pace, seats } = room;
      const from = seats[seat].name!;
      this.tell(seats[asked].playerId!, { kind: 'rematch', from, gameId, pace });
    }
  }

  private async answerRematch({ playerId, accept }: AnswerRematchBody): Promise<Response> {
    const room = await getRoom(this.ctx.storage);
    const game = await getGame(this.ctx.storage);
    if (!room || room.removalFailures || !game?.state.result) {
      return noRematch();
    }
    const seat = ([0, 1] as const).find((index) => room.seats[index].playerId === playerId);
    if (seat === undefined) {
      return noRematch();
    }
    if (await this.forgetExpiredRematch(room)) {
      this.sendResult(room, game);
    }
    await this.hideBlockedVote(room);
    const { rematch } = room;
    if (!rematch?.votes[otherSeat(seat)] || (rematch.hiddenFrom === seat && !rematch.votes[seat])) {
      return noRematch();
    }
    if (!accept) {
      if (rematch.gameId !== undefined) {
        return noRematch();
      }
      await this.dropRematch(room);
      await this.storeRematch(room, game);
      await this.forgetRequest(room.gameId);
      this.sendResult(room, game, { reason: 'declined', seat });
      return new Response(null, { status: 204 });
    }
    if (rematch.gameId !== undefined) {
      return Response.json({ gameId: rematch.gameId });
    }
    rematch.votes[seat] = true;
    const refused = await this.openRematch(room, game, playerId);
    if (refused) {
      const player = refused.seat === seat ? 'you' : 'opponent';
      return Response.json({ error: refused.reason, player }, { status: 409 });
    }
    return rematch.gameId === undefined
      ? Response.json({ error: 'unavailable' }, { status: 503 })
      : Response.json({ gameId: rematch.gameId });
  }

  private async takeBackVote({ playerId }: TakeBackVoteBody): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    const game = await getGame(this.ctx.storage);
    if (!room || room.removalFailures || !game?.state.result) {
      return;
    }
    const seat = ([0, 1] as const).find((index) => room.seats[index].playerId === playerId);
    if (seat === undefined || !room.rematch?.votes[seat] || room.rematch.gameId !== undefined) {
      return;
    }
    await this.dropRematch(room);
    await this.storeRematch(room, game);
    await this.forgetRequest(room.gameId);
    this.sendResult(room, game);
  }

  private async openRematch(
    room: Room,
    game: StoredGame,
    answeredBy?: string,
  ): Promise<RematchRefusal> {
    const rematch = room.rematch!;
    const id =
      rematch.pendingId === undefined
        ? this.env.GAME_ROOM.newUniqueId()
        : this.env.GAME_ROOM.idFromString(rematch.pendingId);
    const gameId = id.toString();
    let refused: RematchRefusal;
    let created = false;
    // A rejection that escapes `blockConcurrencyWhile` resets the room.
    try {
      const claimed = await this.claimRematch(room, gameId);
      if (!claimed.ok) {
        refused = claimed.error;
      } else {
        const [first, second] = claimed.value;
        const init: InitBody = {
          playerId: first.id,
          name: first.name,
          pace: room.pace,
          second: {
            playerId: second.id,
            name: second.name,
            starter: otherSeat(game.state.starter),
          },
          present: [first.id, second.id].filter(
            (playerId, seat) => playerId === answeredBy || this.sees(seat as PlayerIndex),
          ),
        };
        const response = await this.env.GAME_ROOM.get(id).fetch('https://room/init', {
          method: 'POST',
          body: JSON.stringify(init),
        });
        created = response.ok;
      }
    } catch (error) {
      console.error('could not open the rematch', error);
    }
    delete rematch.retryAt;
    delete rematch.pendingId;
    if (created) {
      rematch.gameId = gameId;
    } else {
      if (refused) {
        await this.releaseClaim(room, gameId);
        delete room.rematch;
      } else {
        await this.removeClaim(gameId);
        rematch.pendingId = gameId;
        rematch.retryAt = Date.now() + REMATCH_RETRY_MS;
      }
    }
    await this.storeRematch(room, game);
    if (created || refused) {
      await this.forgetRequest(room.gameId);
    }
    this.sendResult(room, game, refused);
    return refused;
  }

  private async claimRematch(
    { gameId, pace, seats }: Room,
    rematchId: string,
  ): Promise<Result<[Player, Player], NonNullable<RematchRefusal>>> {
    const now = Date.now();
    const players: Player[] = [];
    for (const seat of [0, 1] as const) {
      const playerId = seats[seat].playerId!;
      const player = await getPlayer(this.env.DB, playerId);
      if (!player) {
        return err({ reason: 'player-gone', seat });
      }
      if (!(await claimOpenGame(this.env.DB, rematchId, playerId, now, pace, gameId))) {
        return err({ reason: 'too-many-games', seat });
      }
      players.push(player);
    }
    return ok(players as [Player, Player]);
  }

  private async followRematch(room: Room, game: StoredGame, now: number): Promise<void> {
    if (await this.forgetUnansweredVote(room)) {
      this.sendResult(room, game);
    }
    const retryAt = room.rematch?.retryAt;
    if (retryAt === undefined || retryAt > now) {
      return;
    }
    delete room.rematch!.retryAt;
    await putRoom(this.ctx.storage, room);
    if (this.joinedSockets().length > 0) {
      await this.openRematch(room, game);
    }
  }

  private async forgetUnansweredVote(room: Room): Promise<boolean> {
    const endsAt = voteEndsAt(room);
    if (endsAt === null || endsAt > Date.now()) {
      return false;
    }
    await this.dropRematch(room);
    await putRoom(this.ctx.storage, room);
    await this.forgetRequest(room.gameId);
    return true;
  }

  private async forgetExpiredRematch(room: Room): Promise<boolean> {
    const rematchId = room.rematch?.gameId;
    if (rematchId === undefined) {
      return this.forgetUnansweredVote(room);
    }
    const expired = await this.env.GAME_ROOM.get(this.env.GAME_ROOM.idFromString(rematchId))
      .fetch('https://room/status')
      .then(
        (response) => response.status === 404,
        () => false,
      );
    if (expired) {
      delete room.rematch;
      await putRoom(this.ctx.storage, room);
    }
    return expired;
  }

  private async dropRematch(room: Room): Promise<void> {
    const pendingId = room.rematch?.pendingId;
    delete room.rematch;
    if (pendingId !== undefined) {
      await this.releaseClaim(room, pendingId);
    }
  }

  private async releaseClaim(room: Room, gameId: string): Promise<void> {
    if (await this.removeClaim(gameId)) {
      return;
    }
    const { ids = [], attempts = 0 } = room.staleClaims ?? {};
    room.staleClaims = {
      ids: [...new Set([...ids, gameId])],
      at: Date.now() + rowRetryDelay(attempts + 1),
      attempts: attempts + 1,
    };
  }

  private async retryStaleClaims(room: Room, now: number): Promise<void> {
    const stale = room.staleClaims;
    if (!stale || stale.at > now) {
      return;
    }
    const left: string[] = [];
    for (const gameId of stale.ids) {
      if (!(await this.removeClaim(gameId))) {
        left.push(gameId);
      }
    }
    delete room.staleClaims;
    if (left.length > 0) {
      const attempts = stale.attempts + 1;
      room.staleClaims = { ids: left, at: now + rowRetryDelay(attempts), attempts };
    }
    await putRoom(this.ctx.storage, room);
  }

  private async removeClaim(gameId: string): Promise<boolean> {
    try {
      await removeOpenGame(this.env.DB, gameId);
      return true;
    } catch (error) {
      console.error('could not remove the open game', error);
      return false;
    }
  }

  private async storeRematch(room: Room, game: StoredGame): Promise<void> {
    await Promise.all([
      putRoom(this.ctx.storage, room),
      this.ctx.storage.setAlarm(nextAlarm(room, game, Date.now())),
    ]);
  }

  private async showRequest(room: Room, seat: PlayerIndex): Promise<void> {
    try {
      await putRematchInvite(this.env.DB, {
        gameId: room.gameId,
        askerId: room.seats[seat].playerId!,
        askedId: room.seats[otherSeat(seat)].playerId!,
        pace: room.pace,
        askedAt: room.rematch!.askedAt,
        expiresAt: voteEndsAt(room)!,
      });
    } catch (error) {
      console.error('could not add the rematch request', error);
    }
  }

  private async forgetGameInvite(gameId: string): Promise<void> {
    try {
      await removeGameInvite(this.env.DB, gameId);
    } catch (error) {
      console.error('could not remove the invite', error);
    }
  }

  private async forgetRequest(gameId: string): Promise<void> {
    try {
      await removeRematchInvite(this.env.DB, gameId);
    } catch (error) {
      console.error('could not remove the rematch request', error);
    }
  }

  private async hideBlockedVote(room: Room): Promise<void> {
    const { rematch } = room;
    if (!rematch || rematch.votes[0] === rematch.votes[1] || rematch.gameId !== undefined) {
      return;
    }
    const asked = rematch.votes[0] ? 1 : 0;
    if (rematch.hiddenFrom === undefined && (await this.ignores(room, asked, otherSeat(asked)))) {
      rematch.hiddenFrom = asked;
      await putRoom(this.ctx.storage, room);
    }
  }

  private async ignores(room: Room, seat: PlayerIndex, other: PlayerIndex): Promise<boolean> {
    try {
      return await hasBlocked(this.env.DB, room.seats[seat].playerId!, room.seats[other].playerId!);
    } catch (error) {
      console.error('could not check the blocks', error);
      return false;
    }
  }

  private async isGone(playerId: string): Promise<boolean> {
    try {
      return !(await getPlayer(this.env.DB, playerId));
    } catch (error) {
      console.error('could not read the player', error);
      return false;
    }
  }

  private sendResult(
    room: Room,
    game: StoredGame,
    refused?: RematchRefusal,
    except?: PlayerIndex,
  ): void {
    for (const { socket, seat } of this.joinedSockets()) {
      if (seat !== except) {
        send(socket, gameOverFor(room, game, seat, refused));
      }
    }
  }

  private broadcast(room: Room, game: StoredGame, events: GameEvent[]): void {
    for (const { socket, seat } of this.joinedSockets()) {
      for (const message of messagesFor(room, game, events, seat)) {
        send(socket, message);
      }
    }
  }

  // A replaced socket loses its seat, so that its close is no drop.
  private replaceSockets(seat: PlayerIndex): void {
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = attachmentOf(socket);
      if (attachment.seat !== seat) {
        continue;
      }
      socket.serializeAttachment({ ...attachment, seat: null } satisfies Attachment);
      if (socket.readyState === WebSocket.READY_STATE_OPEN) {
        socket.close(REPLACED_CLOSE_CODE, 'replaced');
      }
    }
  }

  private async drop(ws: WebSocket): Promise<void> {
    await this.ctx.blockConcurrencyWhile(async () => {
      const { seat } = attachmentOf(ws);
      if (seat !== null) {
        await this.disconnect(seat);
      }
    });
    await this.followChange();
  }

  private async disconnect(seat: PlayerIndex): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    // A close can follow an error of the same socket.
    if (!room || room.removalFailures || !room.seats[seat].connected) {
      return;
    }
    const dropped = room.seats[seat];
    const byDeploy = dropped.version !== this.env.CF_VERSION.id;
    dropped.connected = false;
    const game = await getGame(this.ctx.storage);
    if (!game) {
      await putRoom(this.ctx.storage, room);
      return;
    }
    const retimed =
      byDeploy && room.pace === 'live' && !game.state.result
        ? { ...game, deadline: Date.now() + LIVE_TURN_MS }
        : game;
    await Promise.all([putRoom(this.ctx.storage, room), putGame(this.ctx.storage, retimed)]);
    this.unlisted ||= retimed !== game;
    this.showSeats(room, retimed, seat);
  }

  private showSeats(room: Room, game: StoredGame, changed: PlayerIndex): void {
    for (const { socket, seat } of this.joinedSockets()) {
      if (seat !== changed) {
        send(socket, stateFor(room, game, seat));
      }
    }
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
