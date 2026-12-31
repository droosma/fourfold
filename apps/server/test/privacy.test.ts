import { createDeck, newGame, playGame, viewFor } from '@fourfold/engine';
import type { GameEvent, GameState, PlayerIndex } from '@fourfold/engine';
import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

import type { Room, StoredGame } from '../src/storage.js';
import { messagesFor } from '../src/views.js';
import { ORIGIN, connect, dealtRoom, nextOf, readStorage, signIn, untilSaved } from './helpers.js';

const deck = createDeck();
const allIds = [...deck.cards, ...deck.frost].map((card) => card.id);

describe('privacy of the deal', () => {
  it('sends no seat the seed or a card that viewFor hides', async () => {
    const { gameId, stub, players, clients } = await dealtRoom();
    const again = await connect(gameId, players[0]);
    again.join();
    await nextOf(again, 'joined');
    await nextOf(again, 'state');
    const third = await connect(gameId, await signIn());
    third.join();
    await nextOf(third, 'error');
    const { state } = (await readStorage(stub)).game!;

    const seen = [
      { seat: 0, frames: [...clients[0]!.frames, ...again.frames] },
      { seat: 1, frames: clients[1]!.frames },
    ] as const;

    expect(state.seed).toMatch(/^[0-9a-f]{32}$/);
    for (const { seat, frames } of seen) {
      const text = frames.join('');
      const view = JSON.stringify(viewFor(state, seat));
      const hidden = allIds.filter((id) => !view.includes(`"${id}"`));
      expect(hidden.length).toBeGreaterThan(0);
      expect(hidden.filter((id) => text.includes(`"${id}"`))).toEqual([]);
      expect(text).not.toContain(state.seed);
    }
    for (const id of allIds) {
      expect(third.frames.join('')).not.toContain(`"${id}"`);
    }
  });

  it('gives every game its own seed', async () => {
    const first = await dealtRoom();
    const second = await dealtRoom();

    const seeds = [first, second].map(
      async ({ stub }) => (await readStorage(stub)).game!.state.seed,
    );

    expect(await seeds[0]).not.toBe(await seeds[1]);
  });
});

const room: Room = {
  gameId: 'random-game',
  pace: 'live',
  createdAt: 0,
  seats: [
    { playerId: 'a', name: 'Ana', connected: true },
    { playerId: 'b', name: 'Bo', connected: true },
  ],
};

const stored = (state: GameState): StoredGame => ({
  state,
  deadline: null,
  startedAt: 0,
  movedAt: 0,
  turns: [0, 0],
});

const shownToAll = (events: readonly GameEvent[]) =>
  events.flatMap((event) => {
    if (event.type === 'drew' && event.source === 'floor') return [event.card!.id];
    if (event.type === 'turnedUp') return [event.card.id];
    return event.type === 'played' ? event.paid : [];
  });

const laidFaceDown = (events: readonly GameEvent[], by: PlayerIndex) =>
  events.flatMap((event) =>
    event.type === 'played' && event.player === by && event.as.type === 'bare'
      ? [event.cardId!]
      : [],
  );

describe('privacy of a whole game', () => {
  it('puts no hidden card id in a frame in 20 random games', { timeout: 120_000 }, () => {
    for (let game = 0; game < 20; game++) {
      const seed = `privacy-${game}`;
      const faceDown: [string[], string[]] = [[], []];
      const dealt = stored(newGame(seed, 0));
      const leaksOf = (after: StoredGame, events: GameEvent[]) =>
        ([0, 1] as const).flatMap((seat) => {
          const other = seat === 0 ? 1 : 0;
          faceDown[other].push(...laidFaceDown(events, other));
          const known = shownToAll(events);
          const hidden = [
            ...after.state.pile.map((card) => card.id),
            ...after.state.players[other].hand.map((card) => card.id),
            ...faceDown[other],
          ].filter((id) => !known.includes(id));
          const frames = JSON.stringify(messagesFor(room, after, events, seat));
          return hidden.filter((id) => frames.includes(`"${id}"`));
        });

      expect(leaksOf(dealt, [])).toEqual([]);
      const { state } = playGame(seed, ['easy', 'easy'], ({ after, events }) => {
        expect(leaksOf(stored(after), events)).toEqual([]);
      });
      expect(state.result).not.toBeNull();
    }
  });
});

describe('privacy of a block', () => {
  it('tells the blocked player nothing and puts no id of another player in a reply', async () => {
    const { gameId, players, clients, stub } = await dealtRoom();
    const [ana, bo] = players;
    const cy = await signIn(Date.now(), 'Cy');
    clients[0]!.send(JSON.stringify({ type: 'resign' }));
    for (const client of clients) {
      await nextOf(client, 'events');
      await nextOf(client, 'state');
      await nextOf(client, 'gameOver');
    }
    await untilSaved(stub);

    const replies = new Map<typeof ana, string[]>([ana, bo, cy].map((player) => [player, []]));
    const call = async (player: typeof ana, method: string, path: string, body?: unknown) => {
      const response = await SELF.fetch(`${ORIGIN}${path}`, {
        method,
        headers: { cookie: player.cookie, origin: ORIGIN },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      replies.get(player)!.push(text);
      return { status: response.status, text };
    };

    const link = JSON.parse((await call(ana, 'POST', '/api/me/friend-links')).text) as {
      code: string;
    };
    expect((await call(ana, 'POST', '/api/me/blocks', { gameId })).status).toBe(204);

    for (const path of ['/api/friend-link/open', '/api/friend-link/accept']) {
      const blocked = await call(bo, 'POST', path, { code: link.code });
      const unknown = await call(bo, 'POST', path, { code: 'no-such-code' });
      expect(blocked).toEqual(unknown);
    }
    expect(await call(bo, 'POST', `/api/games/${gameId}/friend`)).toEqual({
      status: 200,
      text: JSON.stringify({ friend: 'asked' }),
    });
    expect((await call(bo, 'GET', `/api/games/${gameId}/friend`)).text).toBe(
      JSON.stringify({ friend: 'asked' }),
    );
    clients[1]!.send(JSON.stringify({ type: 'rematch' }));
    expect(await nextOf(clients[1]!, 'gameOver')).toMatchObject({ rematchVotes: [false, true] });
    await nextOf(clients[0]!, 'gameOver');

    for (const player of [ana, bo, cy]) {
      for (const path of ['me', 'me/games', 'me/friends', 'me/friend-links', 'me/blocks']) {
        expect((await call(player, 'GET', `/api/${path}`)).status).toBe(200);
      }
    }
    expect(JSON.parse(replies.get(ana)!.at(-3)!)).toEqual({ friends: [], requests: [] });
    expect(JSON.parse(replies.get(ana)!.at(-4)!)).toMatchObject({ rematches: [], invites: [] });
    expect(replies.get(bo)!.join('')).not.toMatch(/block(?!s":\[\])/);

    const frames = [clients[0]!.frames, clients[1]!.frames, []];
    [ana, bo, cy].forEach((player, index) => {
      const seen = [...replies.get(player)!, ...frames[index]!].join('');
      for (const other of [ana, bo, cy].filter((each) => each !== player)) {
        expect(seen).not.toContain(other.player.id);
      }
    });
  });
});
