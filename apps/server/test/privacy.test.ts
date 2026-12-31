import { createDeck, newGame, playGame, viewFor } from '@fourfold/engine';
import type { GameEvent, GameState, PlayerIndex } from '@fourfold/engine';
import { describe, expect, it } from 'vitest';

import type { Room, StoredGame } from '../src/storage.js';
import { messagesFor } from '../src/views.js';
import { connect, dealtRoom, nextOf, readStorage, signIn } from './helpers.js';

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
      const leaksOf = (before: StoredGame, after: StoredGame, events: GameEvent[]) =>
        ([0, 1] as const).flatMap((seat) => {
          const other = seat === 0 ? 1 : 0;
          faceDown[other].push(...laidFaceDown(events, other));
          const known = shownToAll(events);
          const hidden = [
            ...after.state.pile.map((card) => card.id),
            ...after.state.players[other].hand.map((card) => card.id),
            ...faceDown[other],
          ].filter((id) => !known.includes(id));
          const frames = JSON.stringify(messagesFor(room, before, after, events, seat));
          return hidden.filter((id) => frames.includes(`"${id}"`));
        });

      expect(leaksOf(dealt, dealt, [])).toEqual([]);
      const { state } = playGame(seed, ['easy', 'easy'], ({ before, after, events }) => {
        expect(leaksOf(stored(before), stored(after), events)).toEqual([]);
      });
      expect(state.result).not.toBeNull();
    }
  });
});
