import type { LiveSearchMessage } from '@fourfold/protocol';

import { LIVE_JOIN_MS, LIVE_NOBODY_MS, LIVE_RESUME_MS, LIVE_RETRY_MS } from './clock.js';
import type { Env } from './env.js';
import { choose, nextChange } from './livePairs.js';
import { MAX_OPEN_GAMES, claimMatch, countOpenGames, removeOpenGame } from './openGames.js';
import { answerPings } from './pings.js';
import { getPlayer } from './players.js';
import type { InitBody, JoinCheck } from './room.js';
import { isStruck, rememberStrangers } from './searches.js';

const REFUSED_CLOSE_CODE = 4000;

const STOPPED_CLOSE_CODES = [1000, 1001, 1005];

type Search = {
  playerId: string;
  askedAt: number;
  struck: boolean;
  socket: string;
  gameId?: string;
  lostAt?: number;
};

type Match = { gameId: string; joinBy: number; playerIds: string[] };

type Attachment = { playerId: string; socket: string; version: string; toldNobody?: boolean };

type Refusal = Extract<LiveSearchMessage, { type: 'refused' }>['code'];

const searchKey = (playerId: string) => `search:${playerId}`;
const matchKey = (gameId: string) => `match:${gameId}`;

const attachmentOf = (ws: WebSocket) => ws.deserializeAttachment() as Attachment;

const send = (ws: WebSocket, message: LiveSearchMessage) => ws.send(JSON.stringify(message));

function refuse(ws: WebSocket, code: Refusal): void {
  send(ws, { type: 'refused', code });
  ws.close(REFUSED_CLOSE_CODE, code);
}

const searching = (askedAt: number): LiveSearchMessage => ({
  type: 'searching',
  waitedMs: Date.now() - askedAt,
});

const tellNobody = (ws: WebSocket, toldNobody: boolean) =>
  ws.serializeAttachment({ ...attachmentOf(ws), toldNobody } satisfies Attachment);

const resumeEnded = ({ lostAt }: Search, now: number) =>
  lostAt !== undefined && lostAt + LIVE_RESUME_MS <= now;

async function all(work: Promise<void>[]): Promise<void> {
  const failed = (await Promise.allSettled(work)).find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}

export class LiveQueue {
  private running: Promise<void> = Promise.resolve();
  private queued: Promise<void> | null = null;

  constructor(
    private readonly ctx: DurableObjectState,
    private readonly env: Env,
  ) {
    answerPings(ctx);
  }

  async connect(request: Request): Promise<Response> {
    const playerId = request.headers.get('X-Player-Id')!;
    const { 0: client, 1: server } = new WebSocketPair();
    const reply = () => new Response(null, { status: 101, webSocket: client });
    let count: number;
    let struck: boolean;
    try {
      [count, struck] = await Promise.all([
        countOpenGames(this.env.DB, playerId, Date.now()),
        isStruck(this.env.DB, playerId),
      ]);
    } catch (error) {
      console.error('could not search', error);
      server.accept();
      refuse(server, 'unavailable');
      return reply();
    }
    const key = searchKey(playerId);
    const stored = await this.ctx.storage.get<Search>(key);
    const old = stored && !resumeEnded(stored, Date.now()) ? stored : undefined;
    if (count >= MAX_OPEN_GAMES && old?.gameId === undefined) {
      server.accept();
      refuse(server, 'too-many-games');
      return reply();
    }
    const socket = crypto.randomUUID();
    const askedAt = old?.askedAt ?? Date.now();
    const gameId = old?.gameId;
    const search: Search = { playerId, askedAt, struck, socket, ...(gameId && { gameId }) };
    const replaced = this.ctx.getWebSockets(playerId);
    this.ctx.acceptWebSocket(server, [playerId]);
    const version = this.env.CF_VERSION.id;
    server.serializeAttachment({ playerId, socket, version } satisfies Attachment);
    await this.ctx.storage.put(key, search);
    for (const ws of replaced) {
      if (ws.readyState === WebSocket.READY_STATE_OPEN) refuse(ws, 'replaced');
    }
    send(server, gameId ? { type: 'matched', gameId } : searching(askedAt));
    this.ctx.waitUntil(this.round());
    return reply();
  }

  async close(ws: WebSocket, code?: number): Promise<void> {
    const { playerId, socket, version } = attachmentOf(ws);
    const key = searchKey(playerId);
    const search = await this.ctx.storage.get<Search>(key);
    if (search?.socket === socket) {
      const stopped = code !== undefined && STOPPED_CLOSE_CODES.includes(code);
      if (stopped && version === this.env.CF_VERSION.id) {
        await this.ctx.storage.delete(key);
      } else {
        await this.ctx.storage.put(key, { ...search, lostAt: search.lostAt ?? Date.now() });
      }
    }
    await this.round();
  }

  round(): Promise<void> {
    this.queued ??= this.running
      .catch(() => undefined)
      .then(() => {
        this.queued = null;
        this.running = this.run().catch(async (error: unknown) => {
          console.error('could not match the live searches', error);
          await this.ctx.storage.setAlarm(Date.now() + LIVE_RETRY_MS);
        });
        return this.running;
      });
    return this.queued;
  }

  private socketOf({ playerId, socket }: Search): WebSocket | undefined {
    return this.ctx
      .getWebSockets(playerId)
      .find(
        (ws) => ws.readyState === WebSocket.READY_STATE_OPEN && attachmentOf(ws).socket === socket,
      );
  }

  private async searches(): Promise<Search[]> {
    return [...(await this.ctx.storage.list<Search>({ prefix: 'search:' })).values()];
  }

  private async matches(): Promise<Match[]> {
    return [...(await this.ctx.storage.list<Match>({ prefix: 'match:' })).values()];
  }

  private async run(): Promise<void> {
    const due = (await this.matches()).filter((match) => match.joinBy <= Date.now());
    try {
      await all(due.map((match) => this.checkJoins(match)));
    } catch (error) {
      console.error('could not check a match', error);
    }

    const now = Date.now();
    const waiting: Search[] = [];
    for (const search of await this.searches()) {
      if (this.socketOf(search)) {
        if (search.gameId === undefined) waiting.push(search);
      } else if (search.lostAt === undefined) {
        await this.ctx.storage.put(searchKey(search.playerId), { ...search, lostAt: now });
      } else if (resumeEnded(search, now)) {
        await this.ctx.storage.delete(searchKey(search.playerId));
      }
    }
    if (waiting.length > 0) {
      await this.match(waiting, now);
    }
    await this.schedule(now);
  }

  private async match(waiting: Search[], now: number): Promise<void> {
    let left = await this.facts(waiting);
    const pairs: [Search, Search][] = [];
    for (let pair = choose(left, now); pair; pair = choose(left, now)) {
      const chosen = new Set(pair.map((entry) => entry.playerId));
      left = left.filter((entry) => !chosen.has(entry.playerId));
      const [first, second] = pair.map(({ playerId }) =>
        waiting.find((search) => search.playerId === playerId)!,
      );
      pairs.push([first!, second!]);
    }
    for (const { playerId, askedAt } of left) {
      const ws = this.socketOf(waiting.find((search) => search.playerId === playerId)!);
      if (ws && now - askedAt >= LIVE_NOBODY_MS && !attachmentOf(ws).toldNobody) {
        send(ws, { type: 'nobody' });
        tellNobody(ws, true);
      }
    }
    await all(pairs.map((pair) => this.start(pair)));
  }

  private async facts(waiting: Search[]) {
    const ids = JSON.stringify(waiting.map((search) => search.playerId));
    const listed = 'SELECT value FROM json_each(?1)';
    const [players, blocks] = await this.env.DB.batch<{ id: string; other: string | null }>([
      this.env.DB.prepare(
        `SELECT id, last_stranger_id AS other FROM players WHERE id IN (${listed})`,
      ).bind(ids),
      this.env.DB.prepare(
        `SELECT blocker_id AS id, blocked_id AS other FROM blocks
         WHERE blocker_id IN (${listed}) AND blocked_id IN (${listed})`,
      ).bind(ids),
    ]);
    const lasts = new Map(players!.results.map(({ id, other }) => [id, other]));
    const found = [];
    for (const search of waiting) {
      if (!lasts.has(search.playerId)) {
        await this.end(search, 'unavailable');
        continue;
      }
      found.push({
        ...search,
        lastStranger: lasts.get(search.playerId)!,
        blocked: blocks!.results.flatMap(({ id, other }) =>
          id === search.playerId ? [other!] : [],
        ),
      });
    }
    return found;
  }

  private async end(search: Search, code: Refusal): Promise<void> {
    const ws = this.socketOf(search);
    const key = searchKey(search.playerId);
    if ((await this.ctx.storage.get<Search>(key))?.socket === search.socket) {
      await this.ctx.storage.delete(key);
    }
    if (ws) refuse(ws, code);
  }

  private async stillWaiting(searches: Search[]): Promise<[Search, WebSocket][] | null> {
    const stored = await this.ctx.storage.get<Search>(searches.map((s) => searchKey(s.playerId)));
    const found: [Search, WebSocket][] = [];
    for (const { playerId, socket } of searches) {
      const search = stored.get(searchKey(playerId));
      const ws = search?.socket === socket ? this.socketOf(search) : undefined;
      if (!search || !ws) return null;
      found.push([search, ws]);
    }
    return found;
  }

  private async start(pair: [Search, Search]): Promise<void> {
    if (!(await this.stillWaiting(pair))) return;
    const id = this.env.GAME_ROOM.newUniqueId();
    const gameId = id.toString();
    const playerIds = [pair[0].playerId, pair[1].playerId] as const;
    const now = Date.now();
    if (!(await claimMatch(this.env.DB, gameId, playerIds, now))) {
      for (const search of pair) {
        if ((await countOpenGames(this.env.DB, search.playerId, now)) >= MAX_OPEN_GAMES) {
          await this.end(search, 'too-many-games');
          this.ctx.waitUntil(this.round());
        }
      }
      return;
    }
    try {
      const [first, second] = await Promise.all(
        playerIds.map(async (playerId) => {
          const { id, name } = (await getPlayer(this.env.DB, playerId))!;
          return { playerId: id, name };
        }),
      );
      const init: InitBody = { ...first!, pace: 'live', second: second! };
      const response = await this.env.GAME_ROOM.get(id).fetch('https://room/init', {
        method: 'POST',
        body: JSON.stringify(init),
      });
      if (!response.ok) throw new Error(`the room answered ${response.status}`);
    } catch (error) {
      await removeOpenGame(this.env.DB, gameId);
      throw new Error('could not set up the matched game', { cause: error });
    }
    const match: Match = { gameId, joinBy: Date.now() + LIVE_JOIN_MS, playerIds: [...playerIds] };
    const found = await this.stillWaiting(pair);
    if (!found) {
      await this.ctx.storage.put(matchKey(gameId), match);
      await this.checkJoins(match);
      this.ctx.waitUntil(this.round());
      return;
    }
    await this.ctx.storage.put<Match | Search>({
      [matchKey(gameId)]: match,
      ...Object.fromEntries(
        found.map(([search]) => [searchKey(search.playerId), { ...search, gameId }]),
      ),
    });
    for (const [, ws] of found) {
      send(ws, { type: 'matched', gameId });
    }
  }

  private async checkJoins({ gameId, playerIds }: Match): Promise<void> {
    const room = this.env.GAME_ROOM.get(this.env.GAME_ROOM.idFromString(gameId));
    const response = await room.fetch('https://room/join-check', { method: 'POST' });
    if (!response.ok) throw new Error(`the room answered ${response.status}`);
    const { started, joined } = await response.json<JoinCheck>();
    if (started) {
      await rememberStrangers(this.env.DB, playerIds[0]!, playerIds[1]!);
    }
    for (const playerId of playerIds) {
      const search = await this.ctx.storage.get<Search>(searchKey(playerId));
      if (search?.gameId !== gameId) continue;
      const ws = this.socketOf(search);
      if (started) {
        await this.ctx.storage.delete(searchKey(playerId));
        ws?.close(1000, 'started');
      } else if (joined.includes(playerId)) {
        delete search.gameId;
        await this.ctx.storage.put(searchKey(playerId), search);
        if (ws) {
          send(ws, searching(search.askedAt));
          tellNobody(ws, false);
        }
      } else {
        await this.end(search, 'not-joined');
      }
    }
    await this.ctx.storage.delete(matchKey(gameId));
  }

  private async schedule(now: number): Promise<void> {
    const times = (await this.matches()).map((match) => match.joinBy);
    for (const search of await this.searches()) {
      if (!this.socketOf(search)) {
        times.push((search.lostAt ?? now) + LIVE_RESUME_MS);
      } else if (search.gameId === undefined) {
        times.push(nextChange(search, now) ?? now + LIVE_RESUME_MS);
      }
    }
    if (times.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const at = Math.min(...times);
    const present = Date.now();
    await this.ctx.storage.setAlarm(at > now ? Math.max(at, present) : present + LIVE_RETRY_MS);
  }
}
