import { describe, expect, it } from 'vitest';
import { HAND_LIMIT, playGame } from './index';
import type { BotLevel, GameState, Step } from './index';

const DECK_SIZE = 82;
const FLOOR_LIMIT = 10;
const ACTION_LIMIT = 400;
const TIMEOUT = 20_000;

function cardsIn({ pile, floor, players }: GameState) {
  const placed = players.flatMap((player) => player.forest);
  const ids = [
    ...[...pile, ...floor, ...players.flatMap((player) => player.hand)].map((card) => card.id),
    ...placed.flatMap((tree) => [
      ...(tree.kind === 'bare' ? [] : [tree.cardId]),
      ...Object.values(tree.guests).map((guest) => guest.cardId),
    ]),
  ];
  return { ids, count: ids.length + placed.filter((tree) => tree.kind === 'bare').length };
}

function cardsThatLeft({ before, events }: Step): number {
  return events.reduce((left, event) => {
    if (event.type === 'frost') return left + 1;
    if (event.type === 'floorCleared') return left + event.count;
    if (event.type === 'handSwapped') return left + before.players[event.player].hand.length;
    return left;
  }, 0);
}

describe('whole games', () => {
  it(
    'end with a result in fewer than 400 actions',
    () => {
      for (let game = 0; game < 100; game++) {
        const { state, actions } = playGame(`end-${game}`, ['normal', 'normal']);
        expect(state.result).not.toBeNull();
        expect(actions).toBeLessThan(ACTION_LIMIT);
      }
    },
    TIMEOUT,
  );

  it(
    'keep the cards and the hand limit after every action, and the floor limit until the game ends',
    () => {
      const levels: BotLevel[] = ['easy', 'normal', 'hard'];
      for (let game = 0; game < 30; game++) {
        const level = levels[game % levels.length]!;
        const gone = new Set<string>();
        let total = DECK_SIZE;
        playGame(`rules-${game}`, [level, level], (step) => {
          const { before, after } = step;
          total -= cardsThatLeft(step);
          const { ids, count } = cardsIn(after);
          const present = new Set(ids);
          for (const id of cardsIn(before).ids) if (!present.has(id)) gone.add(id);

          expect(count).toBe(total);
          expect(present.size).toBe(ids.length);
          expect(ids.filter((id) => gone.has(id))).toEqual([]);
          for (const player of after.players) {
            expect(player.hand.length).toBeLessThanOrEqual(HAND_LIMIT);
          }
          if (!after.result) expect(after.floor.length).toBeLessThan(FLOOR_LIMIT);
        });
      }
    },
    TIMEOUT,
  );

  it('gives the same game for the same seed', () => {
    expect(playGame('again', ['easy', 'hard'])).toEqual(playGame('again', ['easy', 'hard']));
  });
});
