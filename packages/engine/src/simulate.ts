import { applyAction } from './actions';
import type { GameEvent } from './actions';
import { chooseAction } from './bot';
import type { BotLevel } from './bot';
import { newGame } from './state';
import type { GameState } from './state';
import { viewFor } from './view';

export type Step = { before: GameState; after: GameState; events: GameEvent[] };

const ACTION_LIMIT = 1000;

export function playGame(
  seed: string,
  levels: [BotLevel, BotLevel],
  onStep?: (step: Step) => void,
): { state: GameState; actions: number } {
  let state = newGame(seed, 0);
  let actions = 0;
  while (!state.result) {
    if (actions === ACTION_LIMIT) throw new Error(`Game ${seed} has no end`);
    const player = state.current;
    const action = chooseAction(viewFor(state, player), levels[player], seed);
    const applied = applyAction(state, player, action);
    if (!applied.ok) throw new Error(`Game ${seed}: ${applied.error}`);
    onStep?.({ before: state, after: applied.value.state, events: applied.value.events });
    state = applied.value.state;
    actions++;
  }
  return { state, actions };
}
