import { createDeck, newGame, viewFor } from '@fourfold/engine';
import type { GameEvent, GameState, PlayerIndex, PlayerState } from '@fourfold/engine';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { cardById } from '../cards/testCards';
import { cardLabel } from '../cards/texts';
import type { TableGame } from '../table/tableGame';
import { TableScreen } from './TableScreen';

const deck = createDeck().cards;
const elk = deck.find((c) => c.type === 'guests' && c.halves[0].kind === 'elk')!;
const hand = deck.slice(0, 6);
const open = [deck[40]!, deck[60]!];

type Changes = Partial<GameState> & { player?: Partial<PlayerState>; bot?: Partial<PlayerState> };

function gameOf(
  { player, bot, ...changes }: Changes,
  game: Partial<TableGame>,
  seat: PlayerIndex = 0,
) {
  const base = newGame('table', 0);
  const state: GameState = {
    ...base,
    floor: open,
    players: [
      { hand, forest: [], canSwap: false, ...player },
      { hand: deck.slice(10, 17), forest: [], canSwap: false, ...bot },
    ],
    ...changes,
  };
  return {
    view: viewFor(state, seat),
    opponent: { name: 'Bot', bot: true },
    waiting: false,
    recent: [],
    act: vi.fn(() => null),
    ...game,
  };
}

function show(changes: Changes = {}, game: Partial<TableGame> = {}, seat?: PlayerIndex) {
  const props = { game: gameOf(changes, game, seat), onHome: vi.fn(), onPlayAgain: vi.fn() };
  const view = render(<TableScreen {...props} />);
  const update = (after: Changes, more: Partial<TableGame> = {}) =>
    view.rerender(<TableScreen {...props} game={gameOf(after, more)} />);
  return { ...props, act: props.game.act, update, ...view };
}

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const drawButton = () => button(/^Draw, \d+ cards? left in the pile$/);
const handRegion = () => screen.getByRole('region', { name: 'Your hand' });

describe('TableScreen', () => {
  it('shows both players, the forest floor, the hand and the cards left', () => {
    show();
    expect(button('You, 0 trees, 6 cards, 0 points')).toBeDefined();
    expect(button('Bot, 0 trees, 7 cards, 0 points')).toBeDefined();
    const floor = screen.getByRole('region', { name: 'Forest floor' });
    expect(within(floor).getAllByRole('button')).toHaveLength(2);
    expect(within(handRegion()).getAllByRole('button')).toHaveLength(6);
    expect(screen.getByRole('img', { name: '0 of 3 frost cards' })).toBeDefined();
    expect(screen.getByText('Draw 2 cards or play 1')).toBeDefined();
    expect(drawButton().textContent).toBe(`Draw ${newGame('table', 0).pile.length}`);
  });

  it('names a pile of one card in the singular', () => {
    show({ pile: deck.slice(17, 18) });
    expect(button('Draw, 1 card left in the pile')).toBeDefined();
  });

  it('draws from the pile', () => {
    const { act } = show();
    press(/^Draw, \d+ cards? left in the pile$/);
    expect(act).toHaveBeenCalledExactlyOnceWith({ type: 'draw', source: 'pile' });
  });

  it('shows a floor card large and takes it', () => {
    const { act } = show();
    press(cardLabel(open[1]!));
    expect(
      screen.queryByRole('button', { name: /^Draw, \d+ cards? left in the pile$/ }),
    ).toBeNull();
    press('Take this card');
    expect(act).toHaveBeenCalledExactlyOnceWith({
      type: 'draw',
      source: 'floor',
      cardId: open[1]!.id,
    });
    expect(drawButton()).toBeDefined();
  });

  it('goes back from a floor card without an action', () => {
    const { act } = show();
    press(cardLabel(open[0]!));
    press('Back');
    expect(screen.queryByRole('button', { name: 'Take this card' })).toBeNull();
    expect(act).not.toHaveBeenCalled();
  });

  it('asks for the second card after one draw', () => {
    show({ step: 'second-draw' });
    expect(screen.getByText('Draw 1 more card')).toBeDefined();
  });

  it.each<[string, Changes, Partial<TableGame>]>([
    ['with 10 cards', { player: { hand: deck.slice(0, 10) } }, {}],
    ['during the turn of the bot', { current: 1 }, { waiting: true }],
    ['after the end', { result: { scores: [0, 0], winners: [0, 1], reason: 'completed' } }, {}],
  ])('does not let the player draw %s', (_, changes, game) => {
    show(changes, game);
    if (changes.result) press('Look at the forests');
    expect(drawButton().disabled).toBe(true);
    press(cardLabel(open[0]!));
    expect(button('Take this card').disabled).toBe(true);
  });

  it('shows the forest of the bot and never its hand', () => {
    show({ bot: { forest: [{ cardId: 't', kind: 'yew', guests: {} }] } });
    press(/^Bot/);
    const forest = screen.getByRole('region', { name: 'Forest' });
    expect(within(forest).getByRole('button', { name: /^Yew/ })).toBeDefined();
    expect(
      within(handRegion())
        .getAllByRole('button')
        .map((b) => b.ariaLabel),
    ).toEqual(hand.map((card) => cardLabel(cardById(card.id))));
  });

  it('says that the bot has no trees yet', () => {
    show();
    press(/^Bot/);
    expect(screen.getByText('The bot has no trees yet.')).toBeDefined();
  });

  it('offers to swap the hand only when that is allowed', () => {
    const without = show();
    expect(screen.queryByRole('button', { name: 'Swap this hand' })).toBeNull();
    without.unmount();

    const { act } = show({ player: { canSwap: true } });
    press('Swap this hand');
    expect(act).toHaveBeenCalledExactlyOnceWith({ type: 'swapHand' });
  });

  it('names what the bot played in a live region', () => {
    const recent: GameEvent[] = [
      { type: 'drew', player: 0, source: 'pile', card: hand[0]! },
      {
        type: 'played',
        player: 1,
        cardId: elk.id,
        as: { type: 'guest', half: 0, treeId: 't' },
        paid: [],
      },
    ];
    show({}, { recent });
    expect(screen.getByRole('status').textContent).toBe('The bot played Elk on the left.');
  });

  describe('against a person', () => {
    const opponent = { name: 'Ben', bot: false };
    const saysBot = () => /\bbot\b/i.test(document.body.innerHTML);

    it('names them in the tab, the empty forest, the status and the message', () => {
      const recent: GameEvent[] = [{ type: 'handSwapped', player: 1 }];
      show({ current: 1 }, { opponent, waiting: true, recent });
      press('Ben, 0 trees, 7 cards, 0 points');
      expect(screen.getByText('Ben has no trees yet.')).toBeDefined();
      expect(screen.getByText('Ben is playing…')).toBeDefined();
      expect(screen.getByRole('status').textContent).toBe('Ben swapped their hand.');
      expect(saysBot()).toBe(false);
    });

    it('names them in the result', () => {
      show({ result: { scores: [0, 0], winners: [1], reason: 'completed' } }, { opponent });
      expect(screen.getByRole('dialog', { name: 'Ben wins' })).toBeDefined();
      expect(screen.getByRole('region', { name: 'Ben' })).toBeDefined();
      expect(saysBot()).toBe(false);
    });

    it('shows the own side of seat 1 on the first tab', () => {
      const forests: Changes = {
        player: { forest: [{ cardId: 't', kind: 'yew', guests: {} }] },
        bot: { forest: [{ cardId: 'u', kind: 'alder', guests: {} }] },
      };
      const recent: GameEvent[] = [
        { type: 'played', player: 0, cardId: null, as: { type: 'bare' }, paid: [] },
      ];
      show({ ...forests, current: 1 }, { opponent, recent }, 1);
      const forest = () => within(screen.getByRole('region', { name: 'Forest' }));
      expect(button(/^You, 1 tree, 7 cards, /).getAttribute('aria-pressed')).toBe('true');
      expect(forest().getByRole('button', { name: /^Alder/ })).toBeDefined();
      expect(within(handRegion()).getAllByRole('button')).toHaveLength(7);
      expect(screen.getByRole('status').textContent).toBe('Ben played a bare tree.');
      press(/^Ben/);
      expect(forest().getByRole('button', { name: /^Yew/ })).toBeDefined();
    });
  });

  it('goes home', () => {
    const { onHome } = show();
    press('Home');
    expect(onHome).toHaveBeenCalledOnce();
  });

  it('closes the result to show the forests and opens it again', () => {
    show({ result: { scores: [0, 0], winners: [0, 1], reason: 'completed' } });
    expect(screen.getByRole('dialog', { name: 'A draw' })).toBeDefined();
    press('Look at the forests');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button('Show the result'));
    press('Show the result');
    expect(screen.getByRole('dialog', { name: 'A draw' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Show the result' })).toBeNull();
  });

  describe('closing a floor card', () => {
    it('gives the focus back to the pressed floor card', () => {
      show();
      press(cardLabel(open[1]!));
      press('Back');
      expect(document.activeElement).toBe(button(cardLabel(open[1]!)));
    });

    it('gives the focus to the draw button after the card was taken', () => {
      show();
      press(cardLabel(open[1]!));
      press('Take this card');
      expect(document.activeElement).toBe(drawButton());
    });

    it('gives the focus to the status line when the draw button is off', () => {
      const { update } = show();
      press(cardLabel(open[1]!));
      update({ current: 1, floor: [open[0]!] }, { waiting: true });
      expect(document.activeElement?.textContent).toContain('The bot is playing');
    });

    it('closes when the bot takes the card and stays closed when the card comes back', () => {
      const { update } = show({ current: 1 }, { waiting: true });
      press(cardLabel(open[1]!));
      update({ current: 1, floor: [open[0]!] }, { waiting: true });
      expect(screen.queryByRole('button', { name: 'Take this card' })).toBeNull();
      update({});
      expect(screen.queryByRole('button', { name: 'Take this card' })).toBeNull();
      expect(button(cardLabel(open[1]!))).toBeDefined();
    });

    it('does not take the focus again when the card comes back to the floor', () => {
      const { update } = show();
      press(cardLabel(open[1]!));
      press('Back');
      update({ floor: [open[0]!] });
      update({});
      expect(document.activeElement).not.toBe(button(cardLabel(open[1]!)));
    });

    it.each<[string, Changes, Partial<TableGame>]>([
      ['the bot plays', { current: 1 }, { waiting: true }],
      ['the first draw is done', { step: 'second-draw' }, {}],
    ])('keeps the card and the tab on a press on the hand while %s', (_, changes, game) => {
      show(changes, game);
      press(/^Bot/);
      press(cardLabel(open[0]!));
      fireEvent.click(within(handRegion()).getAllByRole('button')[0]!);
      expect(button('Take this card')).toBeDefined();
      expect(button(/^Bot/).getAttribute('aria-pressed')).toBe('true');
    });

    it('closes on a look at the forests, so the result can be shown again', () => {
      const { update } = show();
      press(cardLabel(open[0]!));
      update({ result: { scores: [0, 0], winners: [0, 1], reason: 'completed' } });
      press('Look at the forests');
      expect(screen.queryByRole('button', { name: 'Take this card' })).toBeNull();
      expect(document.activeElement).toBe(button('Show the result'));
    });
  });

  it('shows only the result when the game ends with a drafted card and an open tree', () => {
    const player: Partial<PlayerState> = {
      hand: [cardById('tree-yew-1')],
      forest: [{ cardId: 'host', kind: 'alder', guests: {} }],
    };
    const { update } = show({ player });
    fireEvent.click(within(handRegion()).getByRole('button'));
    press(/^Alder/);
    update({ player, result: { scores: [0, 0], winners: [0, 1], reason: 'completed' } });
    expect(screen.getAllByRole('dialog')).toEqual([screen.getByRole('dialog', { name: 'A draw' })]);
    press('Look at the forests');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
  });

  describe('playing a card', () => {
    const cardOf = (id: string) => deck.find((c) => c.id === id)!;
    const yew = cardOf('tree-yew-1');
    const guest = cardOf('guests-raven-newt');
    const one = cardOf('tree-yew-2');
    const two = cardOf('tree-pine-1');
    const player: Partial<PlayerState> = {
      hand: [yew, guest, one, two],
      forest: [{ cardId: 'host', kind: 'alder', guests: {} }],
    };
    const inHand = (card: (typeof deck)[number]) =>
      fireEvent.click(
        within(handRegion()).getAllByRole('button')[player.hand!.indexOf(card as never)]!,
      );
    const playButton = () => button('Play');

    it('plays a tree that is paid for, and marks the cards that match', () => {
      const { act } = show({ player });
      inHand(yew);
      expect(screen.queryByRole('region', { name: 'Forest floor' })).toBeNull();
      expect(screen.getByText('Match: another turn')).toBeDefined();
      expect(screen.getByText('Pay: tap 2 cards in your hand')).toBeDefined();
      expect(within(handRegion()).getAllByText('Match').length).toBeGreaterThan(0);
      expect(playButton().disabled).toBe(true);
      inHand(one);
      inHand(two);
      expect(screen.getByText(/^Paid/).textContent).toBe('Paid, no match');
      press('Play');
      expect(act).toHaveBeenCalledExactlyOnceWith({
        type: 'play',
        cardId: yew.id,
        as: { type: 'tree' },
        pay: [one.id, two.id],
      });
      expect(screen.getByRole('region', { name: 'Forest floor' })).toBeDefined();
    });

    it('says that a payment is a match', () => {
      const same = cardOf('tree-yew-3');
      show({ player: { hand: [yew, one, same] } });
      const cards = within(handRegion()).getAllByRole('button');
      cards.forEach((card) => fireEvent.click(card));
      expect(screen.getByText('Paid with a match')).toBeDefined();
    });

    it('says only that a card without a match bonus is paid', () => {
      show({ player: { hand: [two, one] } });
      const cards = within(handRegion()).getAllByRole('button');
      cards.forEach((card) => fireEvent.click(card));
      expect(screen.getByText('Paid')).toBeDefined();
    });

    it('plays a guest on a tree of the own forest', () => {
      const { act } = show({ player });
      inHand(guest);
      press(/^Bot/);
      press(/^Alpine newt/);
      press(/^Alder/);
      inHand(one);
      press('Play');
      expect(act).toHaveBeenCalledExactlyOnceWith({
        type: 'play',
        cardId: guest.id,
        as: { type: 'guest', half: 1, treeId: 'host' },
        pay: [one.id],
      });
    });

    it('plays a card face down', () => {
      const { act } = show({ player });
      inHand(guest);
      press('Face down');
      press('Play');
      expect(act).toHaveBeenCalledExactlyOnceWith({
        type: 'play',
        cardId: guest.id,
        as: { type: 'bare' },
        pay: [],
      });
    });

    it.each([
      ['Cancel', () => press('Cancel')],
      ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ])('leaves the hand as it was after %s', (_, leave) => {
      const { act } = show({ player });
      const before = handRegion().innerHTML;
      inHand(yew);
      inHand(one);
      leave();
      expect(handRegion().innerHTML).toBe(before);
      expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
      expect(act).not.toHaveBeenCalled();
    });
  });

  describe('marking what changed', () => {
    const tree = (cardId: string, kind: 'alder' | 'yew' | 'bare') => ({ cardId, kind, guests: {} });
    const mine = [tree('a', 'alder'), tree('bare-0-1', 'bare')];
    const theirs = [tree('y', 'yew'), tree('bare-1-1', 'bare')];
    const forests: Changes = { player: { forest: mine }, bot: { forest: theirs } };
    const played = (
      player: 0 | 1,
      as: Extract<GameEvent, { type: 'played' }>['as'],
    ): GameEvent => ({ type: 'played', player, cardId: null, as, paid: [] });
    const changed = () =>
      within(screen.getByRole('region', { name: 'Forest' }))
        .queryAllByRole('button')
        .filter((tile) => tile.getAttribute('aria-description') === 'changed last')
        .map((tile) => tile.ariaLabel!.split(',')[0]);
    const marked = () =>
      within(handRegion())
        .queryAllByRole('button', { name: /, new$/ })
        .map((b) => b.ariaLabel);
    const newLabel = (card: (typeof deck)[number]) => `${cardLabel(card)}, new`;

    it.each<[string, GameEvent[], string[], string[]]>([
      ['a guest of the bot', [played(1, { type: 'guest', half: 0, treeId: 'y' })], [], ['Yew']],
      ['a bare tree of the bot', [played(1, { type: 'bare' })], [], ['Bare tree']],
      [
        'a guest of the player',
        [played(0, { type: 'guest', half: 0, treeId: 'a' })],
        ['Alder'],
        [],
      ],
      ['a bare tree of the player', [played(0, { type: 'bare' })], ['Bare tree'], []],
      [
        'the last play only',
        [played(0, { type: 'bare' }), played(1, { type: 'guest', half: 0, treeId: 'y' })],
        [],
        ['Yew'],
      ],
    ])('marks the tree of %s', (_, recent, own, bots) => {
      show(forests, { recent });
      expect(changed()).toEqual(own);
      press(/^Bot/);
      expect(changed()).toEqual(bots);
    });

    it('marks drawn and gained cards until the next action', () => {
      const recent: GameEvent[] = [
        { type: 'drew', player: 0, source: 'pile', card: hand[1]! },
        { type: 'gained', player: 0, reason: 'bonus', cards: [hand[3]!] },
        { type: 'drew', player: 1, source: 'floor', card: hand[4]! },
      ];
      const { update } = show({}, { recent });
      expect(marked()).toEqual([newLabel(hand[1]!), newLabel(hand[3]!)]);
      update({}, { recent: [{ type: 'drew', player: 0, source: 'pile', card: hand[5]! }] });
      expect(marked()).toEqual([newLabel(hand[5]!)]);
    });

    it('takes the label away while the player plays a card', () => {
      const yew = cardById('tree-yew-1');
      const one = cardById('tree-yew-2');
      const other = cardById('tree-pine-1');
      const recent: GameEvent[] = [
        { type: 'gained', player: 0, reason: 'effect', cards: [yew, one, other] },
      ];
      show({ player: { hand: [yew, one, other] } }, { recent });
      expect(marked()).toHaveLength(3);
      fireEvent.click(within(handRegion()).getAllByRole('button')[0]!);
      expect(marked()).toEqual([]);
      expect(within(handRegion()).getAllByText('Match')).toHaveLength(1);
      press('Cancel');
      expect(marked()).toHaveLength(3);
    });
  });

  describe('looking at a tree', () => {
    const forest: PlayerState['forest'] = [
      {
        cardId: 'first',
        kind: 'aspen',
        guests: {
          above: { cardId: 'g1', kind: 'siskin' },
          left: { cardId: 'g2', kind: 'newt' },
          right: { cardId: 'g3', kind: 'elk' },
        },
      },
      { cardId: 'last', kind: 'alder', guests: {} },
    ];
    const tile = () => button(/^Aspen, /);
    const dialog = () => screen.queryByRole('dialog');

    it('shows parts that add up to the points on the tile', () => {
      show({ player: { forest } });
      const onTile = Number(tile().textContent);
      fireEvent.click(tile());
      const parts = [
        ...within(dialog()!)
          .getAllByRole('group')
          .map((place) => place.querySelector('em')!.textContent),
        dialog()!.querySelector('p b')!.textContent,
      ];
      expect(parts).toHaveLength(4);
      expect(parts.reduce((sum, part) => sum + parseInt(part, 10), 0)).toBe(onTile);
    });

    it('steps through the trees and around', () => {
      show({ player: { forest } });
      fireEvent.click(tile());
      press('Next tree');
      expect(screen.getByRole('dialog', { name: 'Alder' })).toBeDefined();
      press('Next tree');
      expect(screen.getByRole('dialog', { name: 'Aspen' })).toBeDefined();
      press('Previous tree');
      expect(screen.getByRole('dialog', { name: 'Alder' })).toBeDefined();
    });

    it.each<[string, () => void]>([
      ['Escape', () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })],
      ['a press outside', () => fireEvent.click(dialog()!.parentElement!)],
    ])('closes on %s and gives the focus back to the tile', (_, leave) => {
      show({ player: { forest } });
      fireEvent.click(tile());
      expect(dialog()!.contains(document.activeElement)).toBe(true);
      leave();
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(tile());
    });

    it('shows a tree of the bot', () => {
      show({ bot: { forest } });
      press(/^Bot/);
      fireEvent.click(tile());
      expect(screen.getByRole('group', { name: 'Elk on the right' })).toBeDefined();
    });

    it('keeps the chosen card when Escape closes the sheet', () => {
      show({ player: { forest, hand: [cardById('tree-yew-1')] } });
      fireEvent.click(within(handRegion()).getByRole('button'));
      fireEvent.click(tile());
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(dialog()).toBeNull();
      expect(button('Play')).toBeDefined();
    });
  });
});
