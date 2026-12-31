import { createDeck, viewFor } from '@fourfold/engine';
import { describe, expect, it } from 'vitest';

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
