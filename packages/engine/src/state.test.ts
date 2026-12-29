import { describe, expect, it } from 'vitest';
import { createDeck, newGame } from './index';
import type { GameState, PlayerIndex } from './index';

const STARTERS: readonly PlayerIndex[] = [0, 1];
const SEEDS = Array.from({ length: 200 }, (_, i) => `seed-${i}`);

const allCards = (state: GameState) => [...state.pile, ...state.players.flatMap((p) => p.hand)];
const hasTree = (state: GameState, player: PlayerIndex) =>
  state.players[player].hand.some((card) => card.type === 'tree');

describe('newGame', () => {
  it.each(STARTERS)('deals 6 cards to starter %i and 7 to the other player', (starter) => {
    const state = newGame('forest', starter);
    expect(state.players[starter].hand).toHaveLength(6);
    expect(state.players[starter === 0 ? 1 : 0].hand).toHaveLength(7);
  });

  it.each(STARTERS)('starts the first turn of starter %i with nothing played', (starter) => {
    const state = newGame('forest', starter);
    expect(state).toMatchObject({
      seed: 'forest',
      starter,
      current: starter,
      turn: 1,
      step: 'act',
      floor: [],
      frost: 0,
      result: null,
    });
    expect(state.players.map((p) => p.forest)).toEqual([[], []]);
  });

  it.each(STARTERS)('holds each of the 82 cards once for starter %i', (starter) => {
    const { cards, frost } = createDeck();
    const ids = allCards(newGame('forest', starter)).map((card) => card.id);
    expect(ids).toHaveLength(82);
    expect(ids.sort()).toEqual([...cards, ...frost].map((card) => card.id).sort());
  });

  it('puts one frost card on top of the lowest third and two below it', () => {
    for (const seed of SEEDS) {
      for (const starter of STARTERS) {
        const { pile } = newGame(seed, starter);
        const frostAt = pile.flatMap((card, i) => (card.type === 'frost' ? [i] : []));
        const lowestThird = Math.ceil((pile.length - 3) / 3);
        expect(pile).toHaveLength(69);
        expect(frostAt).toHaveLength(3);
        expect(frostAt[0]).toBe(pile.length - 3 - lowestThird);
      }
    }
  });

  it('puts the other two frost cards at many places, down to the bottom', () => {
    const places = new Set(
      SEEDS.flatMap((seed) =>
        newGame(seed, 0)
          .pile.flatMap((card, i) => (card.type === 'frost' ? [i] : []))
          .slice(1),
      ),
    );
    expect(places).toContain(45);
    expect(places).toContain(68);
    expect(places.size).toBe(24);
  });

  it('gives an equal state for the same seed and another for another seed', () => {
    expect(newGame('forest', 0)).toEqual(newGame('forest', 0));
    expect(newGame('forest', 0)).not.toEqual(newGame('meadow', 0));
  });

  it('gives a state that stays equal through JSON', () => {
    const state = newGame('forest', 1);
    expect(JSON.parse(JSON.stringify(state))).toStrictEqual(state);
  });

  it('allows a swap only for a hand without a tree, for each player', () => {
    const seen = new Set<string>();
    for (const seed of SEEDS) {
      for (const starter of STARTERS) {
        const state = newGame(seed, starter);
        for (const player of STARTERS) {
          const { canSwap } = state.players[player];
          expect(canSwap).toBe(!hasTree(state, player));
          seen.add(`${player}-${canSwap}`);
        }
      }
    }
    expect([...seen].sort()).toEqual(['0-false', '0-true', '1-false', '1-true']);
  });
});
