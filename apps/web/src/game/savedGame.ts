import type { GameState } from '@fourfold/engine';
import { BOT_LEVELS } from '../botLevel';
import type { BotLevel } from '../botLevel';

export type SavedGame = { version: 1; level: BotLevel; state: GameState };

const KEY = 'fourfold.game';
const VERSION = 1;

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isSeat = (value: unknown) => value === 0 || value === 1;

const isPlayer = (value: unknown) =>
  isObject(value) &&
  Array.isArray(value.hand) &&
  Array.isArray(value.forest) &&
  typeof value.canSwap === 'boolean';

const isState = (value: unknown) =>
  isObject(value) &&
  typeof value.seed === 'string' &&
  isSeat(value.starter) &&
  isSeat(value.current) &&
  typeof value.turn === 'number' &&
  (value.step === 'act' || value.step === 'second-draw') &&
  Array.isArray(value.pile) &&
  Array.isArray(value.floor) &&
  typeof value.frost === 'number' &&
  Array.isArray(value.players) &&
  value.players.length === 2 &&
  value.players.every(isPlayer) &&
  (value.result === null || isObject(value.result));

const isSavedGame = (value: unknown): value is SavedGame =>
  isObject(value) &&
  value.version === VERSION &&
  BOT_LEVELS.some((level) => level === value.level) &&
  isState(value.state);

function withReason(game: SavedGame): SavedGame {
  const { result } = game.state;
  if (!result) return game;
  return {
    ...game,
    state: { ...game.state, result: { ...result, reason: result.reason ?? 'completed' } },
  };
}

export function loadGame(): SavedGame | null {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    return isSavedGame(stored) ? withReason(stored) : null;
  } catch {
    return null;
  }
}

export function saveGame(game: SavedGame): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(game));
  } catch {
    return;
  }
}

export function clearGame(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    return;
  }
}
