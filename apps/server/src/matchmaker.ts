import { DurableObject, waitUntil } from 'cloudflare:workers';

import type { Env } from './env.js';
import { LiveQueue } from './liveQueue.js';
import { getPlayer } from './players.js';
import { notify } from './push.js';
import type { InitBody } from './room.js';
import {
  type Match,
  matchOfGame,
  matchWaiting,
  nextOpening,
  rememberStrangers,
  undoMatch,
  waitingPlayers,
} from './searches.js';

export const MATCH_RETRY_MS = 60_000;

export const matchmakerOf = (env: Env) => env.MATCHMAKER.get(env.MATCHMAKER.idFromName('anytime'));

export const liveMatchmakerOf = (env: Env) => env.MATCHMAKER.get(env.MATCHMAKER.idFromName('live'));

export async function wakeMatchmaker(env: Env, at: number): Promise<void> {
  try {
    await matchmakerOf(env).fetch('https://matchmaker/wake', {
      method: 'POST',
      body: JSON.stringify({ at }),
    });
  } catch (error) {
    console.error('could not wake the matchmaker', error);
  }
}

type TakeBack = { gameId: string; match: Match };

const TAKE_BACK = 'takeBack:';

const OPENING = 'opening';

/** One instance for each new game, so that its alarm does not move the alarm of the searches. */
export const openingOf = (env: Env, gameId: string) =>
  env.MATCHMAKER.get(env.MATCHMAKER.idFromName(`${OPENING}:${gameId}`));

/** Call before the batch that can add the open games: a Worker can stop at any time after it. */
export async function keepOpening(env: Env, gameId: string): Promise<void> {
  const response = await openingOf(env, gameId).fetch('https://matchmaker/opening', {
    method: 'POST',
    body: JSON.stringify({ gameId }),
  });
  if (!response.ok) throw new Error(`the matchmaker answered ${response.status}`);
}

export async function forgetOpening(env: Env, gameId: string): Promise<void> {
  try {
    await openingOf(env, gameId).fetch('https://matchmaker/opening', { method: 'DELETE' });
  } catch (error) {
    console.error('could not forget the opening', error);
  }
}

async function takeBack(env: Env, { gameId, match }: TakeBack): Promise<void> {
  const room = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));
  const response = await room.fetch('https://room/abandon', { method: 'POST' });
  if (!response.ok) throw new Error(`the room answered ${response.status}`);
  await undoMatch(env.DB, gameId, match);
}

async function settleOpening(env: Env, gameId: string): Promise<void> {
  const [first, second] = await matchOfGame(env.DB, gameId);
  if (!first || !second) return;
  const room = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));
  const response = await room.fetch('https://room/opponent', {
    method: 'POST',
    body: JSON.stringify({ playerId: first.playerId }),
  });
  if (response.ok) return;
  if (response.status !== 404) throw new Error(`the room answered ${response.status}`);
  await takeBack(env, { gameId, match: [first, second] });
  await wakeMatchmaker(env, Date.now());
}

async function takeBackLater(env: Env, pending: TakeBack): Promise<boolean> {
  try {
    const response = await matchmakerOf(env).fetch('https://matchmaker/take-back', {
      method: 'POST',
      body: JSON.stringify(pending),
    });
    return response.ok;
  } catch (error) {
    console.error('could not keep the match to take back', error);
    return false;
  }
}

export async function openMatch(
  env: Env,
  id: DurableObjectId,
  match: Match,
  askerId: string | null,
): Promise<'opened' | 'waiting' | 'lost'> {
  const gameId = id.toString();
  try {
    const [first, second] = await Promise.all(
      match.map(async ({ playerId }) => {
        const { id, name } = (await getPlayer(env.DB, playerId))!;
        return { playerId: id, name };
      }),
    );
    const init: InitBody = {
      ...first!,
      pace: 'relaxed',
      second: second!,
      present: [first!.playerId, second!.playerId],
    };
    const response = await env.GAME_ROOM.get(id).fetch('https://room/init', {
      method: 'POST',
      body: JSON.stringify(init),
    });
    if (!response.ok) throw new Error(`the room answered ${response.status}`);
    for (const [player, opponent] of [
      [first!, second!],
      [second!, first!],
    ] as const) {
      if (player.playerId === askerId) continue;
      waitUntil(
        notify(env, player.playerId, {
          kind: 'match',
          from: opponent.name,
          gameId,
          pace: 'relaxed',
        }),
      );
    }
  } catch (error) {
    console.error('could not set up the matched game', error);
    try {
      await takeBack(env, { gameId, match });
    } catch (undoError) {
      console.error('could not take the match back', undoError);
      return (await takeBackLater(env, { gameId, match })) ? 'waiting' : 'lost';
    }
    await wakeMatchmaker(env, Date.now() + MATCH_RETRY_MS);
    return 'waiting';
  }
  try {
    await rememberStrangers(env.DB, match[0].playerId, match[1].playerId);
  } catch (error) {
    console.error('could not remember the opponents', error);
  }
  return 'opened';
}

export class Matchmaker extends DurableObject<Env> {
  private readonly live = new LiveQueue(this.ctx, this.env);

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      return this.live.connect(request);
    }
    const { pathname } = new URL(request.url);
    if (pathname === '/opening') {
      await this.opening(request);
    } else if (pathname === '/take-back') {
      await this.keep(await request.json<TakeBack>());
    } else {
      const { at } = await request.json<{ at: number }>();
      await this.wake(at);
    }
    return new Response(null, { status: 204 });
  }

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    await this.live.close(ws, code);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.live.close(ws);
  }

  override async alarm(): Promise<void> {
    if (this.ctx.id.equals(this.env.MATCHMAKER.idFromName('live'))) {
      return this.live.round();
    }
    if (!this.ctx.id.equals(this.env.MATCHMAKER.idFromName('anytime'))) {
      return this.settle();
    }
    const now = Date.now();
    await this.retryTakeBacks(now);
    for (const playerId of await waitingPlayers(this.env.DB, now)) {
      const id = this.env.GAME_ROOM.newUniqueId();
      let match: Match | null;
      try {
        await keepOpening(this.env, id.toString());
        match = await matchWaiting(this.env.DB, playerId, id.toString(), now);
      } catch (error) {
        console.error('could not match the searches', error);
        await this.wake(Date.now() + MATCH_RETRY_MS);
        continue;
      }
      if (match && (await openMatch(this.env, id, match, null)) === 'lost') continue;
      await forgetOpening(this.env, id.toString());
    }
    const next = await nextOpening(this.env.DB, now);
    if (next !== null) await this.wake(next);
  }

  private async opening(request: Request): Promise<void> {
    if (request.method === 'DELETE') {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    const { gameId } = await request.json<{ gameId: string }>();
    await this.ctx.storage.put(OPENING, gameId);
    await this.ctx.storage.setAlarm(Date.now() + MATCH_RETRY_MS);
  }

  private async settle(): Promise<void> {
    const gameId = await this.ctx.storage.get<string>(OPENING);
    if (gameId === undefined) return;
    try {
      await settleOpening(this.env, gameId);
      await this.ctx.storage.deleteAll();
    } catch (error) {
      console.error('could not settle the opening', error);
      await this.ctx.storage.setAlarm(Date.now() + MATCH_RETRY_MS);
    }
  }

  private async keep(pending: TakeBack): Promise<void> {
    await this.ctx.storage.put(`${TAKE_BACK}${pending.gameId}`, pending);
    await this.wake(Date.now() + MATCH_RETRY_MS);
  }

  private async retryTakeBacks(now: number): Promise<void> {
    const pending = await this.ctx.storage.list<TakeBack>({ prefix: TAKE_BACK });
    for (const [key, match] of pending) {
      try {
        await takeBack(this.env, match);
        await this.ctx.storage.delete(key);
      } catch (error) {
        console.error('could not take the match back', error);
        await this.wake(now + MATCH_RETRY_MS);
      }
    }
  }

  private async wake(at: number): Promise<void> {
    const set = await this.ctx.storage.getAlarm();
    if (set === null || at < set) await this.ctx.storage.setAlarm(at);
  }
}
