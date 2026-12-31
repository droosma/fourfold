import {
  applyAction,
  chooseAction,
  createRng,
  eventsFor,
  newGame,
  randomInt,
  viewFor,
} from '@fourfold/engine';
import type { Action, ActionError, GameEvent, PlayerIndex } from '@fourfold/engine';
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadLevel } from '../botLevel';
import type { BotLevel } from '../botLevel';
import type { TableGame } from '../table/tableGame';
import { newSeed } from './newSeed';
import { clearGame, loadGame, saveGame } from './savedGame';
import type { SavedGame } from './savedGame';

export type BotGame = TableGame & { level: BotLevel };

type Start = { level: BotLevel; seed: string } | 'saved';
type Session = { game: SavedGame; recent: GameEvent[] };

const PLAYER: PlayerIndex = 0;
const BOT: PlayerIndex = 1;
const BOT_DELAY = 900;
const OPPONENT = { name: 'Bot', bot: true };

function startedGame(level: BotLevel, seed: string): SavedGame {
  const starter = randomInt(createRng(`${seed}:starter`), 2) as PlayerIndex;
  return { version: 1, level, state: newGame(seed, starter) };
}

function open(start: Start): Session {
  if (start === 'saved') {
    const game = loadGame() ?? startedGame(loadLevel(), newSeed());
    return { game, recent: [] };
  }
  return { game: startedGame(start.level, start.seed), recent: [] };
}

/** `start` is read once. A new game needs a new `key`. */
export function useBotGame(start: Start): BotGame {
  const [session, setSession] = useState(() => open(start));
  const latest = useRef(session);

  const apply = useCallback((seat: PlayerIndex, action: Action): ActionError | null => {
    const { game, recent } = latest.current;
    const applied = applyAction(game.state, seat, action);
    if (!applied.ok) return applied.error;
    const events = eventsFor(applied.value.events, PLAYER);
    const newTurn = seat === PLAYER && game.state.step === 'act';
    latest.current = {
      game: { ...game, state: applied.value.state },
      recent: newTurn ? events : [...recent, ...events],
    };
    saveGame(latest.current.game);
    setSession(latest.current);
    return null;
  }, []);

  useEffect(() => {
    if (start !== 'saved') clearGame();
    saveGame(latest.current.game);
  }, []);

  const { state, level } = session.game;
  const waiting = !state.result && state.current === BOT;

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      const error = apply(BOT, chooseAction(viewFor(state, BOT), level, state.seed));
      if (error) throw new Error(`The bot chose an action that is not allowed: ${error}`);
    }, BOT_DELAY);
    return () => clearTimeout(timer);
  }, [waiting, state, level, apply]);

  const act = useCallback((action: Action) => apply(PLAYER, action), [apply]);

  return {
    view: viewFor(state, PLAYER),
    level,
    opponent: OPPONENT,
    waiting,
    recent: session.recent,
    act,
  };
}
