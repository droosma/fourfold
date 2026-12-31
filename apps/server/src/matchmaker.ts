import { DurableObject, waitUntil } from 'cloudflare:workers';

import type { Env } from './env.js';
import { getPlayer } from './players.js';
import { notify } from './push.js';
import type { InitBody } from './room.js';
import {
  type Match,
  matchWaiting,
  nextOpening,
  rememberStrangers,
  undoMatch,
  waitingPlayers,
} from './searches.js';

export const MATCH_RETRY_MS = 60_000;

export const matchmakerOf = (env: Env) => env.MATCHMAKER.get(env.MATCHMAKER.idFromName('anytime'));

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
      await undoMatch(env.DB, gameId, match);
    } catch (undoError) {
      console.error('could not take the match back', undoError);
      return 'lost';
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
  override async fetch(request: Request): Promise<Response> {
    const { at } = await request.json<{ at: number }>();
    await this.wake(at);
    return new Response(null, { status: 204 });
  }

  override async alarm(): Promise<void> {
    const now = Date.now();
    for (const playerId of await waitingPlayers(this.env.DB, now)) {
      const id = this.env.GAME_ROOM.newUniqueId();
      const match = await matchWaiting(this.env.DB, playerId, id.toString(), now);
      if (match) await openMatch(this.env, id, match, null);
    }
    const next = await nextOpening(this.env.DB, now);
    if (next !== null) await this.wake(next);
  }

  private async wake(at: number): Promise<void> {
    const set = await this.ctx.storage.getAlarm();
    if (set === null || at < set) await this.ctx.storage.setAlarm(at);
  }
}
