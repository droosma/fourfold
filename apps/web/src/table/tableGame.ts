import type { Action, ActionError, GameEvent, PlayerView } from '@fourfold/engine';
import type { Pace } from '@fourfold/protocol';

export type TableGame = {
  view: PlayerView;
  recent: GameEvent[];
  opponent: { name: string; bot: boolean };
  waiting: boolean;
  act(action: Action): ActionError | null;
  /** Only a game against a person has this. */
  online?: OnlineTable;
};

export type OnlineTable = {
  pace: Pace;
  turnEndsAt: number | null;
  connected: boolean;
  opponentConnected: boolean;
  /** True from a move until the server answers it. */
  pending: boolean;
  claim(): void;
  resign(): void;
};

export const THE_BOT = 'The bot';

export function sentenceName({ name, bot }: TableGame['opponent']): string {
  return bot ? THE_BOT : name;
}
