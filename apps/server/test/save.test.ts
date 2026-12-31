import { chooseAction } from '@fourfold/engine';
import { MyGames } from '@fourfold/protocol';
import {
  SELF,
  evictDurableObject,
  runDurableObjectAlarm,
  runInDurableObject,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';

import { IDLE_GAME_MS, KEEP_FINISHED_MS } from '../src/clock.js';
import { finishedGame, saveGame } from '../src/games.js';
import { listOpenGames } from '../src/openGames.js';
import { ORIGIN, dealtRoom, nextOf, readStorage, setClock, untilSaved } from './helpers.js';

const START = 1_900_000_000_000;

type Dealt = Awaited<ReturnType<typeof dealtRoom>>;

const rowsOf = async (gameId: string) => ({
  games: (await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).all()).results,
  seats: (
    await env.DB.prepare('SELECT * FROM game_players WHERE game_id = ? ORDER BY seat')
      .bind(gameId)
      .all<{ player_id: string | null; outcome: string; summary: string }>()
  ).results,
});

async function readEnd({ clients }: Dealt) {
  for (const client of clients) {
    await nextOf(client, 'events');
    await nextOf(client, 'state');
    await nextOf(client, 'gameOver');
  }
}

async function resign(room: Dealt, loser: 0 | 1) {
  room.clients[loser]!.send(JSON.stringify({ type: 'resign' }));
  await readEnd(room);
}

async function alarmAt(room: Dealt, now: number) {
  setClock(now);
  expect(await runDurableObjectAlarm(room.stub)).toBe(true);
}

async function failSaves() {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  await env.DB.prepare(
    "CREATE TRIGGER no_games BEFORE INSERT ON games BEGIN SELECT RAISE(ABORT, 'no'); END",
  ).run();
  const repair = () => env.DB.prepare('DROP TRIGGER IF EXISTS no_games').run();
  return { logged, repair };
}

const attempted = (room: Dealt, attempts: number, at: number) =>
  vi.waitFor(async () => {
    const { game, alarm } = await readStorage(room.stub);
    expect(game).toMatchObject({ unsaved: true, rowDue: { attempts, at } });
    expect(alarm).toBe(at);
  });

describe('the save of a finished game', () => {
  it('is one row and two seats, also when the save runs twice', async () => {
    setClock(START);
    const room = await dealtRoom();
    await resign(room, 0);
    await untilSaved(room.stub);
    const saved = await rowsOf(room.gameId);

    const stored = await readStorage(room.stub);
    await saveGame(env.DB, finishedGame(stored.room!, stored.game!)!);

    expect(await rowsOf(room.gameId)).toEqual(saved);
    expect(saved.games).toEqual([
      {
        id: room.gameId,
        pace: 'live',
        started_at: START,
        ended_at: START,
        starter: room.states[0].view.current,
        end_reason: 'resign',
      },
    ]);
    const seat = (index: 0 | 1, outcome: string) => ({
      game_id: room.gameId,
      seat: index,
      player_id: room.players[index].player.id,
      ended_at: START,
      outcome,
      summary: JSON.stringify({
        score: stored.game!.state.result!.scores[index],
        trees: 0,
        guests: 0,
        timeouts: 0,
        turns: 0,
      }),
    });
    expect(saved.seats).toEqual([seat(0, 'lost'), seat(1, 'won')]);
    expect(stored.alarm).toBe(START + KEEP_FINISHED_MS);
  });

  it('counts the turns and the rows of a completed game', { timeout: 60_000 }, async () => {
    setClock(START);
    const room = await dealtRoom();
    const views = [room.states[0].view, room.states[1].view];
    while (!views[0]!.result) {
      const seat = views[0]!.current;
      const action = chooseAction(views[seat]!, 'easy', 'full-game');
      room.clients[seat]!.send(JSON.stringify({ type: 'act', action }));
      for (const viewer of [0, 1] as const) {
        await nextOf(room.clients[viewer]!, 'events');
        views[viewer] = (await nextOf(room.clients[viewer]!, 'state')).view;
      }
    }
    await untilSaved(room.stub);

    const { state } = (await readStorage(room.stub)).game!;
    const summaries = (await rowsOf(room.gameId)).seats.map(
      (row) => JSON.parse(row.summary) as Record<string, number>,
    );
    expect(summaries[0]!.turns! + summaries[1]!.turns!).toBe(state.turn);
    expect(summaries.map(({ score }) => score)).toEqual(state.result!.scores);
    expect(summaries.map(({ trees }) => trees)).toEqual(
      state.players.map(({ forest }) => forest.length),
    );
  });

  it('counts no turns before the deploy for a game that was stored without them', async () => {
    const room = await dealtRoom();
    const states = [...room.states];
    const endTurn = async () => {
      const seat = (await readStorage(room.stub)).game!.state.current;
      const view = states[seat]!.view;
      const action = chooseAction({ ...view, current: seat }, 'easy', 'deploy');
      room.clients[seat]!.send(JSON.stringify({ type: 'act', action }));
      for (const client of room.clients) {
        await nextOf(client, 'events');
        states[client === room.clients[0] ? 0 : 1] = await nextOf(client, 'state');
      }
      return seat;
    };
    let turn = (await readStorage(room.stub)).game!.state.turn;
    const playTurn = async () => {
      let seat;
      do seat = await endTurn();
      while ((await readStorage(room.stub)).game!.state.turn === turn);
      turn += 1;
      return seat;
    };
    await playTurn();
    await runInDurableObject(room.stub, async (_room, { storage }) => {
      const stored = (await storage.get<Record<string, unknown>>('game'))!;
      delete stored.turns;
      await storage.put('game', stored);
    });

    const after = await playTurn();
    await resign(room, 0);
    await untilSaved(room.stub);

    const { seats } = await rowsOf(room.gameId);
    expect(seats.map((row) => (JSON.parse(row.summary) as { turns: number }).turns)).toEqual(
      after === 0 ? [1, 0] : [0, 1],
    );
  });

  it('tries again after 5 and 10 seconds when D1 fails twice, also after a restart', async () => {
    setClock(START);
    const room = await dealtRoom();
    const { logged, repair } = await failSaves();
    try {
      await resign(room, 0);
      await attempted(room, 1, START + 5_000);
      for (const { player } of room.players) {
        expect(await listOpenGames(env.DB, player.id, START)).toEqual([]);
      }

      await evictDurableObject(room.stub);
      await alarmAt(room, START + 4_000);
      await attempted(room, 1, START + 5_000);
      await alarmAt(room, START + 5_000);
      await attempted(room, 2, START + 15_000);
      expect((await rowsOf(room.gameId)).games).toEqual([]);
    } finally {
      await repair();
    }

    await alarmAt(room, START + 15_000);

    await untilSaved(room.stub);
    expect((await rowsOf(room.gameId)).seats).toHaveLength(2);
    expect((await readStorage(room.stub)).alarm).toBe(START + KEEP_FINISHED_MS);
    expect(logged).toHaveBeenCalledTimes(2);
  });

  it('keeps the room past 24 hours until the game is saved', async () => {
    setClock(START);
    const room = await dealtRoom();
    const { repair } = await failSaves();
    try {
      await resign(room, 0);
      await attempted(room, 1, START + 5_000);
      await alarmAt(room, START + KEEP_FINISHED_MS);
      await attempted(room, 2, START + KEEP_FINISHED_MS + 10_000);
    } finally {
      await repair();
    }

    await alarmAt(room, START + KEEP_FINISHED_MS + 10_000);
    // The deletion is now overdue, so its alarm can fire before the test runs it.
    await runDurableObjectAlarm(room.stub);

    await vi.waitFor(async () => expect((await readStorage(room.stub)).keys).toEqual([]));
    for (const { cookie } of room.players) {
      const response = await SELF.fetch(`${ORIGIN}/api/me/games`, { headers: { cookie } });
      expect(MyGames.parse(await response.json()).finished).toMatchObject([
        { gameId: room.gameId },
      ]);
    }
  });

  it('keeps the game of the other player, without the deleted account', async () => {
    const room = await dealtRoom();
    await resign(room, 0);
    await untilSaved(room.stub);
    const [gone, other] = room.players;

    const response = await SELF.fetch(`${ORIGIN}/api/me`, {
      method: 'DELETE',
      headers: { cookie: gone.cookie, origin: ORIGIN },
    });

    expect(response.status).toBe(204);
    const { games, seats } = await rowsOf(room.gameId);
    expect(games).toHaveLength(1);
    expect(seats.map((row) => row.player_id)).toEqual([null, other.player.id]);
    expect(JSON.stringify([games, seats])).not.toContain(gone.player.id);
  });

  it('saves without an account that is deleted before the save', async () => {
    setClock(START);
    const room = await dealtRoom();
    const { repair } = await failSaves();
    const [gone, other] = room.players;
    try {
      await resign(room, 0);
      await vi.waitFor(async () =>
        expect((await readStorage(room.stub)).game!.rowDue!.attempts).toBe(1),
      );
      await env.DB.batch(
        ['sessions', 'identities'].map((table) =>
          env.DB.prepare(`DELETE FROM ${table} WHERE player_id = ?`).bind(gone.player.id),
        ),
      );
      await env.DB.prepare('DELETE FROM players WHERE id = ?').bind(gone.player.id).run();
    } finally {
      await repair();
    }

    await alarmAt(room, START + 5_000);

    await untilSaved(room.stub);
    expect((await rowsOf(room.gameId)).seats.map((row) => row.player_id)).toEqual([
      null,
      other.player.id,
    ]);
  });

  it('does not save a game that ends without a result', async () => {
    setClock(START);
    const room = await dealtRoom();

    await alarmAt(room, START + IDLE_GAME_MS);

    expect((await readStorage(room.stub)).keys).toEqual([]);
    expect(await rowsOf(room.gameId)).toEqual({ games: [], seats: [] });
  });
});
