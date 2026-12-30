import { applyAction, createDeck, newGame, viewFor } from '@fourfold/engine';
import type { GameState, PlacedTree, PlayerState } from '@fourfold/engine';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { usePlay } from './usePlay';

const deck = createDeck().cards;
const card = (id: string) => deck.find((c) => c.id === id)!;
const aspen = card('tree-aspen-1');
const yew = card('tree-yew-1');
const guest = card('guests-raven-newt');
const fillers = ['tree-pine-1', 'tree-pine-2', 'tree-pine-3'].map(card);
const [one, two, three] = fillers.map((c) => c.id) as [string, string, string];

const host: PlacedTree = { cardId: 'host', kind: 'alder', guests: {} };

function stateWith(player: Partial<PlayerState> = {}): GameState {
  const base = newGame('play', 0);
  return {
    ...base,
    players: [
      { hand: [aspen, yew, guest, ...fillers], forest: [host], canSwap: false, ...player },
      base.players[1],
    ],
  };
}

function start(state = stateWith()) {
  const hook = renderHook(({ view }) => usePlay(view), {
    initialProps: { view: viewFor(state, 0) },
  });
  const run = (step: (play: ReturnType<typeof usePlay>) => void) =>
    act(() => step(hook.result.current));
  return {
    state,
    ...hook,
    hand: (id: string) => run((play) => play.pressHand(id)),
    choose: (choice: 'tree' | 'bare' | 0 | 1) => run((play) => play.choose(choice)),
    tree: (id: string) => run((play) => play.pressTree(id)),
    cancel: () => run((play) => play.cancel()),
  };
}

function accepted({ state, result }: ReturnType<typeof start>) {
  return applyAction(state, 0, result.current.action!).ok;
}

describe('usePlay', () => {
  it('has a free tree ready at once', () => {
    const play = start();
    play.hand(aspen.id);
    expect(play.result.current.missing).toBeNull();
    expect(accepted(play)).toBe(true);
  });

  it('needs two presses for a price of 2 and does not take a third card', () => {
    const play = start();
    play.hand(yew.id);
    play.hand(one);
    expect(play.result.current.missing).toBe('payment');
    expect(play.result.current.action).toBeNull();
    play.hand(two);
    play.hand(three);
    expect(play.result.current.draft!.pay).toEqual([one, two]);
    expect(accepted(play)).toBe(true);
    play.hand(one);
    expect(play.result.current.draft!.pay).toEqual([two]);
  });

  it('takes half, tree and payment in any order, and another half clears them', () => {
    const play = start();
    play.hand(guest.id);
    expect(play.result.current.missing).toBe('half');
    play.choose(0);
    play.hand(one);
    play.tree('host');
    expect(play.result.current.missing).toBe('payment');
    play.hand(two);
    expect(accepted(play)).toBe(true);
    play.choose(1);
    expect(play.result.current.draft).toMatchObject({ treeId: null, pay: [] });
    expect(play.result.current.missing).toBe('tree');
    play.tree('host');
    play.hand(three);
    expect(accepted(play)).toBe(true);
  });

  it('plays any card face down', () => {
    const play = start();
    play.hand(guest.id);
    play.choose('bare');
    expect(accepted(play)).toBe(true);
  });

  it.each<[string, string, boolean]>([
    ['a match', 'tree-hornbeam-2', true],
    ['no match', 'tree-aspen-1', false],
  ])('tells after the payment for a guest half that it is %s', (_, paid, match) => {
    const stork = card('guests-stork-newt');
    const play = start(stateWith({ hand: [stork, card('tree-hornbeam-1'), card(paid)] }));
    play.hand(stork.id);
    play.choose(0);
    play.tree('host');
    play.hand('tree-hornbeam-1');
    play.hand(paid);
    expect(play.result.current.missing).toBeNull();
    expect(play.result.current.match).toBe(match);
  });

  it('says that no tree has the side free', () => {
    const taken: PlacedTree = {
      ...host,
      guests: { above: { cardId: 'x', kind: 'siskin' } },
    };
    const play = start(stateWith({ forest: [taken] }));
    play.hand(guest.id);
    play.choose(0);
    expect(play.result.current.missing).toBe('no-free-side');
    play.hand(yew.id);
    expect(play.result.current.draft!.cardId).toBe(yew.id);
  });

  it('says that there are too few cards', () => {
    const play = start(stateWith({ hand: [yew, ...fillers.slice(0, 1)] }));
    play.hand(yew.id);
    expect(play.result.current.missing).toBe('too-few-cards');
    expect(play.result.current.action).toBeNull();
  });

  it.each<[string, Partial<PlayerState>]>([
    ['there are too few cards', { hand: [yew, card('tree-yew-2')] }],
    [
      'no tree has the side free',
      {
        hand: [card('guests-raven-newt'), card('tree-yew-2'), aspen],
        forest: [{ ...host, guests: { above: { cardId: 'x', kind: 'siskin' } } }],
      },
    ],
  ])('marks no match when %s', (_, player) => {
    const play = start(stateWith(player));
    const [first, ...others] = player.hand!;
    play.hand(first!.id);
    if (first!.type === 'guests') play.choose(0);
    expect(others.some((other) => play.result.current.matches(other))).toBe(false);
  });

  it('closes when the draft card is pressed again or cancelled', () => {
    const play = start();
    play.hand(yew.id);
    play.hand(yew.id);
    expect(play.result.current.draft).toBeNull();
    play.hand(yew.id);
    play.cancel();
    expect(play.result.current.draft).toBeNull();
  });

  it('closes when the turn ends', () => {
    const play = start();
    play.hand(aspen.id);
    const next = applyAction(play.state, 0, play.result.current.action!);
    if (!next.ok) throw new Error(next.error);
    play.rerender({ view: viewFor(next.value.state, 0) });
    expect(play.result.current.draft).toBeNull();
    play.hand(yew.id);
    expect(play.result.current.draft).toBeNull();
  });
});
