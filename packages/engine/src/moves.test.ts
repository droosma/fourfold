import { describe, expect, it } from 'vitest';
import {
  applyAction,
  canAfford,
  canDraw,
  chooseAction,
  createRng,
  HAND_LIMIT,
  isMatch,
  newGame,
  openTrees,
  priceOf,
  viewFor,
} from './index';
import type { Action, Card, GameState, PlacedTree, PlayAction, PlayerIndex } from './index';
import { gameWith, guests, trees } from './test-support';

const hornbeam = trees.find((card) => card.kind === 'hornbeam')!;
const elk = guests.find((card) => card.id === 'guests-elk-bison')!;
const asTree: PlayAction['as'] = { type: 'tree' };
const asBare: PlayAction['as'] = { type: 'bare' };
const asGuest = (half: 0 | 1): PlayAction['as'] => ({ type: 'guest', half, treeId: 'host' });
const viewWith = (hand: Card[], forest: PlacedTree[] = []) =>
  viewFor(gameWith({}, { 0: { hand, forest } }), 0);

describe('priceOf', () => {
  it.each([
    { name: 'a tree', card: hornbeam, as: asTree, price: 3 },
    { name: 'the first half', card: elk, as: asGuest(0), price: 3 },
    { name: 'the second half', card: elk, as: asGuest(1), price: 2 },
    { name: 'a bare tree', card: elk, as: asBare, price: 0 },
    { name: 'guests as a tree', card: elk, as: asTree, price: Infinity },
    { name: 'a tree as a guest', card: hornbeam, as: asGuest(0), price: Infinity },
  ])('prices $name', ({ card, as, price }) => {
    expect(priceOf(card, as)).toBe(price);
  });
});

describe('openTrees', () => {
  it('gives only the trees with that side free', () => {
    const view = viewWith(
      [],
      [
        { cardId: 'taken', kind: 'pine', guests: { left: { cardId: 'g', kind: 'elk' } } },
        { cardId: 'free', kind: 'bare', guests: {} },
      ],
    );

    expect(openTrees(view, 'left')).toEqual(['free']);
    expect(openTrees(view, 'right')).toEqual(['taken', 'free']);
  });
});

describe('canDraw', () => {
  const fromPile: Action = { type: 'draw', source: 'pile' };

  function agrees(state: GameState) {
    for (const seat of [0, 1] as PlayerIndex[]) {
      expect(canDraw(viewFor(state, seat))).toBe(applyAction(state, seat, fromPile).ok);
    }
  }

  it(
    'is true exactly when a draw from the pile is accepted, over random games',
    { timeout: 120_000 },
    () => {
      let fullHands = 0;
      for (let game = 0; game < 20; game++) {
        const seed = `draw-${game}`;
        const rng = createRng(seed);
        let state = newGame(seed, 0);
        for (let actions = 0; !state.result; actions++) {
          if (actions === 1000) throw new Error(`Game ${seed} has no end`);
          agrees(state);
          const player = state.current;
          if (state.players[player].hand.length >= HAND_LIMIT) fullHands++;
          const drawn = rng.next() < 0.7 ? applyAction(state, player, fromPile) : null;
          const applied = drawn?.ok
            ? drawn
            : applyAction(state, player, chooseAction(viewFor(state, player), 'easy', seed));
          if (!applied.ok) throw new Error(`Game ${seed}: ${applied.error}`);
          state = applied.value.state;
        }
        agrees(state);
      }
      expect(fullHands).toBeGreaterThan(0);
    },
  );
});

describe('canAfford', () => {
  it('counts only the other cards in hand', () => {
    const spare = guests.slice(20, 23);

    expect(canAfford(viewWith([hornbeam, ...spare]), hornbeam, asTree)).toBe(true);
    expect(canAfford(viewWith([hornbeam, ...spare.slice(1)]), hornbeam, asTree)).toBe(false);
  });
});

describe('isMatch', () => {
  const pine = trees.filter((card) => card.kind === 'pine');
  const [played, other] = pine as [Card, Card];

  it('is true when every paid card has the color', () => {
    expect(isMatch(played, asTree, [other])).toBe(true);
    expect(isMatch(played, asTree, [other, hornbeam])).toBe(false);
  });

  it('uses the color of the played half', () => {
    const color = elk.type === 'guests' ? elk.halves[1].color : null;
    const paid = trees.find((card) => card.kind === color)!;

    expect(isMatch(elk, asGuest(1), [paid])).toBe(true);
    expect(isMatch(elk, asGuest(0), [paid])).toBe(false);
  });

  it('is false for an empty payment and for a bare tree', () => {
    expect(isMatch(played, asTree, [])).toBe(false);
    expect(isMatch(played, asBare, [other])).toBe(false);
  });
});
