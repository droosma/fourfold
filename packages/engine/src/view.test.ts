import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyAction,
  canAfford,
  createRng,
  eventsFor,
  newGame,
  openTrees,
  priceOf,
  scoreForest,
  shuffle,
  viewFor,
} from './index';
import type { Action, GameEvent, GameState, PlacedTree, PlayAction, Rng } from './index';
import { gameWith, guests, ids } from './test-support';

function movesOf(state: GameState, rng: Rng): Action[] {
  const view = viewFor(state, state.current);
  const plays = view.hand.flatMap((card) => {
    const ways: PlayAction['as'][] = [{ type: 'bare' }, { type: 'tree' }];
    if (card.type === 'guests') {
      for (const half of [0, 1] as const) {
        for (const treeId of openTrees(view, card.halves[half].side)) {
          ways.push({ type: 'guest', half, treeId });
        }
      }
    }
    return ways
      .filter((as) => canAfford(view, card, as))
      .map((as): Action => {
        const others = shuffle(
          view.hand.filter((held) => held !== card),
          rng,
        );
        return { type: 'play', cardId: card.id, as, pay: ids(others.slice(0, priceOf(card, as))) };
      });
  });
  const draws: Action[] = [
    { type: 'draw', source: 'pile' },
    ...view.floor.map((card): Action => ({ type: 'draw', source: 'floor', cardId: card.id })),
  ];
  return [{ type: 'swapHand' }, ...shuffle(draws, rng).slice(0, 2), ...shuffle(plays, rng)];
}

function randomTurn(state: GameState, rng: Rng) {
  for (const action of shuffle(movesOf(state, rng), rng)) {
    const result = applyAction(state, state.current, action);
    if (result.ok) return result.value;
  }
  throw new Error('No legal action');
}

function hiddenFromSeat0(state: GameState, faceDown: readonly string[]) {
  return [...ids(state.pile), ...ids(state.players[1].hand), ...faceDown];
}

const leaks = (shown: unknown, hidden: readonly string[]) => {
  const json = JSON.stringify(shown);
  return hidden.filter((id) => json.includes(`"${id}"`));
};

const takenFromFloor = (events: readonly GameEvent[]) =>
  events.flatMap((event) =>
    event.type === 'drew' && event.source === 'floor' && event.card ? [event.card.id] : [],
  );

const laidFaceDownBySeat1 = (events: readonly GameEvent[]) =>
  events.flatMap((event) =>
    event.type === 'played' && event.player === 1 && event.as.type === 'bare' && event.cardId
      ? [event.cardId]
      : [],
  );

const TIMEOUT = 120_000;

describe('viewFor', () => {
  it('never shows a hidden card during random games', { timeout: TIMEOUT }, async () => {
    await fc.assert(
      fc.property(fc.uuid(), (seed) => {
        const rng = createRng(seed);
        let state = newGame(seed, 0);
        const faceDown: string[] = [];
        while (!state.result) {
          const turn = randomTurn(state, rng);
          state = turn.state;
          faceDown.push(...laidFaceDownBySeat1(turn.events));
          const hidden = hiddenFromSeat0(state, faceDown);
          const known = takenFromFloor(turn.events);
          expect(leaks(viewFor(state, 0), hidden)).toEqual([]);
          expect(
            leaks(
              eventsFor(turn.events, 0),
              hidden.filter((id) => !known.includes(id)),
            ),
          ).toEqual([]);
        }
      }),
      { numRuns: 50 },
    );
  });

  it('shows the own hand and only the count of the other hand and the pile', () => {
    const state = gameWith({ current: 1, turn: 4, frost: 1 });
    const view = viewFor(state, 0);

    expect(view).toMatchObject({
      seat: 0,
      current: 1,
      turn: 4,
      step: 'act',
      hand: state.players[0].hand,
      canSwap: state.players[0].canSwap,
      floor: state.floor,
      pileCount: 10,
      frost: 1,
      result: null,
    });
    expect(view.others).toMatchObject([{ seat: 1, handCount: 7 }]);
  });

  it('gives each seat its forest and the score against the other forest', () => {
    const hawkmoth = (cardId: string) => ({ cardId, kind: 'hawkmoth' }) as const;
    const own: PlacedTree[] = [
      {
        cardId: 'own-tree',
        kind: 'alder',
        guests: { above: hawkmoth('own-1'), below: hawkmoth('own-2') },
      },
    ];
    const other: PlacedTree[] = [
      { cardId: 'other-tree', kind: 'hornbeam', guests: { above: hawkmoth('other-1') } },
    ];
    const view = viewFor(gameWith({}, { 0: { forest: own }, 1: { forest: other } }), 0);

    expect(view.forest).toEqual(own);
    expect(view.score).toEqual(scoreForest(own, [other]));
    expect(view.others[0]?.forest).toEqual(other);
    expect(view.others[0]?.score).toEqual(scoreForest(other, [own]));
  });

  it('does not tell which card lies face down', () => {
    const card = guests[30]!;
    const played = applyAction(gameWith({ current: 1 }), 1, {
      type: 'play',
      cardId: card.id,
      as: { type: 'bare' },
      pay: [],
    });
    if (!played.ok) throw new Error(played.error);

    const { state, events } = played.value;
    expect(leaks(viewFor(state, 0), [card.id])).toEqual([]);
    expect(leaks(eventsFor(events, 0), [card.id])).toEqual([]);
  });
});

describe('eventsFor', () => {
  const card = guests[0]!;

  it('keeps a card taken from the floor and hides one from the pile', () => {
    const events: GameEvent[] = [
      { type: 'drew', player: 1, source: 'floor', card },
      { type: 'drew', player: 1, source: 'pile', card },
    ];

    expect(eventsFor(events, 0)).toEqual([events[0], { ...events[1], card: null }]);
    expect(eventsFor(events, 1)).toEqual(events);
  });

  it('turns the cards that another player gained into a count', () => {
    const events: GameEvent[] = [
      { type: 'gained', player: 1, reason: 'effect', cards: [card, guests[1]!] },
    ];

    expect(eventsFor(events, 0)).toEqual([{ ...events[0], cards: 2 }]);
    expect(eventsFor(events, 1)).toEqual(events);
  });

  it('hides the card that another player laid face down', () => {
    const played = { type: 'played', player: 1, cardId: card.id, paid: [] } as const;
    const events: GameEvent[] = [
      { ...played, as: { type: 'bare' }, paid: [] },
      { ...played, as: { type: 'tree' }, paid: [] },
    ];

    expect(eventsFor(events, 0)).toEqual([{ ...events[0], cardId: null }, events[1]]);
    expect(eventsFor(events, 1)).toEqual(events);
  });
});
