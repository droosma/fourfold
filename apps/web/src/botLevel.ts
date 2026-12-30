import type { BotLevel } from '@fourfold/engine';

export type { BotLevel };

export const BOT_LEVELS: readonly BotLevel[] = ['easy', 'normal', 'hard'];

const KEY = 'fourfold.level';
const FIRST_LEVEL: BotLevel = 'normal';

export function loadLevel(): BotLevel {
  try {
    const stored = window.localStorage.getItem(KEY);
    return BOT_LEVELS.find((level) => level === stored) ?? FIRST_LEVEL;
  } catch {
    return FIRST_LEVEL;
  }
}

export function saveLevel(level: BotLevel): void {
  try {
    window.localStorage.setItem(KEY, level);
  } catch {
    return;
  }
}
