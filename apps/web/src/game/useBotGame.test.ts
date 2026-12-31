import { chooseAction, createDeck, newGame } from '@fourfold/engine';
import type { GameEvent, GameState } from '@fourfold/engine';
import { act, renderHook } from '@testing-library/react';
import { createElement, StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGame, saveGame } from './savedGame';
import { useBotGame } from './useBotGame';

const PLAYER_STARTS = 'seed-0';
const BOT_STARTS = 'seed-1';
const DELAY = 900;
const ACTION_LIMIT = 400;

type Start = Parameters<typeof useBotGame>[0];

const render = (start: Start) => renderHook(() => useBotGame(start), { wrapper: StrictMode });
const wait = (time = DELAY) => act(() => void vi.advanceTimersByTime(time));

type Rendered = ReturnType<typeof render>['result'];

function playerAct(result: Rendered) {
  const action = chooseAction(result.current.view, 'normal', 'player');
  let error: ReturnType<typeof result.current.act> = null;
  act(() => {
    error = result.current.act(action);
  });
  expect(error).toBeNull();
}

function finishPlayerTurn(result: Rendered) {
  while (!result.current.waiting && !result.current.view.result) playerAct(result);
}

function playToEnd(result: Rendered, check: () => void = () => {}) {
  for (let actions = 0; actions < ACTION_LIMIT && !result.current.view.result; actions++) {
    if (result.current.waiting) wait();
    else playerAct(result);
    check();
  }
}

const isHidden = (event: GameEvent) => {
  if (!('player' in event) || event.player !== 1) return true;
  if (event.type === 'drew' && event.source === 'pile') return event.card === null;
  if (event.type === 'gained') return typeof event.cards === 'number';
  if (event.type === 'played' && event.as.type === 'bare') return event.cardId === null;
  return true;
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useBotGame', () => {
  it('lets the seed decide who starts', () => {
    const player = render({ level: 'easy', seed: PLAYER_STARTS });
    expect(player.result.current).toMatchObject({
      waiting: false,
      level: 'easy',
      opponent: { name: 'Bot', bot: true },
    });
    expect(player.result.current.view).toMatchObject({ seat: 0, current: 0 });
    player.unmount();

    const bot = render({ level: 'easy', seed: BOT_STARTS });
    expect(bot.result.current.waiting).toBe(true);
    expect(bot.result.current.view.current).toBe(1);
  });

  it('lets the bot act 900 ms after the turn of the player and thinks until it is back', () => {
    const { result } = render({ level: 'normal', seed: PLAYER_STARTS });
    finishPlayerTurn(result);
    const { turn } = result.current.view;
    const before = loadGame();

    wait(DELAY - 1);
    expect(loadGame()).toEqual(before);
    wait(1);
    expect(loadGame()).not.toEqual(before);

    while (result.current.view.current === 1) {
      expect(result.current.waiting).toBe(true);
      wait();
    }
    expect(result.current.waiting).toBe(false);
    expect(result.current.view.turn).toBeGreaterThan(turn);
    expect(result.current.recent).toContainEqual(
      expect.objectContaining({ type: 'turnEnded', player: 1, next: 0 }),
    );
  });

  it('starts the messages again with the next action of the player', () => {
    const { result } = render({ level: 'normal', seed: PLAYER_STARTS });
    finishPlayerTurn(result);
    while (result.current.waiting) wait();
    playerAct(result);
    expect(result.current.recent.every((event) => !('player' in event) || event.player === 0)).toBe(
      true,
    );
  });

  it('keeps both draws of a turn of the player until the next action of the player', () => {
    const { result } = render({ level: 'normal', seed: PLAYER_STARTS });
    const draw = () => act(() => void result.current.act({ type: 'draw', source: 'pile' }));
    const draws = () =>
      result.current.recent.filter((event) => event.type === 'drew' && event.player === 0);

    draw();
    expect(draws()).toHaveLength(1);
    draw();
    expect(draws()).toHaveLength(2);
    while (result.current.waiting) wait();
    expect(draws()).toHaveLength(2);
    draw();
    expect(draws()).toHaveLength(1);
  });

  it('lets a bot with another turn act again', () => {
    const yews = createDeck().cards.filter((card) => card.type === 'tree' && card.kind === 'yew');
    const base = newGame(PLAYER_STARTS, 0);
    const state: GameState = {
      ...base,
      current: 1,
      players: [base.players[0], { hand: yews.slice(0, 3), forest: [], canSwap: false }],
    };
    saveGame({ version: 1, level: 'normal', state });
    const { result } = render('saved');

    wait();
    expect(result.current.recent).toContainEqual({ type: 'anotherTurn', player: 1 });
    expect(result.current.waiting).toBe(true);
    const { turn } = result.current.view;

    wait();
    wait();
    expect(result.current.view.turn).toBeGreaterThan(turn);
    expect(result.current.waiting).toBe(false);
  });

  it('gives the error of an action that is not allowed and keeps the game', () => {
    const { result } = render({ level: 'normal', seed: BOT_STARTS });
    const before = loadGame();
    let error: unknown;
    act(() => {
      error = result.current.act({ type: 'draw', source: 'pile' });
    });
    expect(error).toBe('not-your-turn');
    expect(loadGame()).toEqual(before);
  });

  it('does not act and does not warn after an unmount during the delay', () => {
    const warn = vi.spyOn(console, 'warn');
    const error = vi.spyOn(console, 'error');
    const { unmount } = render({ level: 'normal', seed: BOT_STARTS });
    const before = loadGame();
    wait(DELAY / 2);
    unmount();
    wait();
    expect(vi.getTimerCount()).toBe(0);
    expect(loadGame()).toEqual(before);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    ['the player', PLAYER_STARTS],
    ['the bot', BOT_STARTS],
  ])('goes on with the same game after a reload on the turn of %s', (_, seed) => {
    const first = render({ level: 'hard', seed });
    const { view, waiting } = first.result.current;
    first.unmount();

    const { result } = render('saved');
    expect(result.current).toMatchObject({ view, waiting, level: 'hard', recent: [] });
  });

  it('goes on after a reload in the middle of the turn of the bot', () => {
    const first = render({ level: 'normal', seed: BOT_STARTS });
    wait();
    const { view } = first.result.current;
    first.unmount();

    const { result } = render('saved');
    expect(result.current.view).toEqual(view);
    playToEnd(result);
    expect(result.current.view.result).not.toBeNull();
  });

  it('replaces the saved game when a new one starts', () => {
    render({ level: 'easy', seed: PLAYER_STARTS }).unmount();
    render({ level: 'hard', seed: BOT_STARTS });
    expect(loadGame()).toMatchObject({ level: 'hard', state: { seed: BOT_STARTS } });
  });

  it('keeps the saved game until the new one is on the screen', () => {
    render({ level: 'easy', seed: PLAYER_STARTS }).unmount();
    const Probe = () => {
      useBotGame({ level: 'hard', seed: BOT_STARTS });
      return null;
    };
    renderToString(createElement(Probe));
    expect(loadGame()).toMatchObject({ level: 'easy' });
  });

  it('starts a game when there is none to go on with', () => {
    const { result } = render('saved');
    expect(result.current.level).toBe('normal');
    expect(result.current.view.turn).toBe(1);
    expect(loadGame()).not.toBeNull();
  });

  it.each(['easy', 'normal', 'hard'] as const)(
    'plays a game against the %s bot to its end without a hidden card in the messages',
    (level) => {
      const { result } = render({ level, seed: PLAYER_STARTS });
      let botEvents = 0;
      playToEnd(result, () => {
        const { recent } = result.current;
        botEvents += recent.filter((event) => 'player' in event && event.player === 1).length;
        expect(recent.filter((event) => !isHidden(event))).toEqual([]);
      });
      expect(botEvents).toBeGreaterThan(0);
      expect(result.current.view.result).not.toBeNull();
      expect(result.current.waiting).toBe(false);
      expect(loadGame()?.state.result).toEqual(result.current.view.result);
    },
    60_000,
  );
});
