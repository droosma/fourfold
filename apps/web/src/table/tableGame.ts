import type { Action, ActionError, GameEvent, PlayerView } from '@fourfold/engine';

export type TableGame = {
  view: PlayerView;
  recent: GameEvent[];
  opponent: { name: string; bot: boolean };
  waiting: boolean;
  act(action: Action): ActionError | null;
};

export const THE_BOT = 'The bot';

export function sentenceName({ name, bot }: TableGame['opponent']): string {
  return bot ? THE_BOT : name;
}
