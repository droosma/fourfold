import { GUESTS, SIDES } from '@fourfold/engine';
import type { ForestScore, Group, PlacedTree, PlayerView } from '@fourfold/engine';
import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { pointsText } from '../cards/texts';
import { sentenceName } from '../table/tableGame';
import type { TableGame } from '../table/tableGame';
import buttons from '../ui/Button.module.css';
import { keepFocusInside } from '../ui/keepFocusInside';
import styles from './ResultSheet.module.css';

type Props = {
  view: PlayerView;
  opponent: TableGame['opponent'];
  onPlayAgain?(): void;
  onLook(): void;
  onHome(): void;
};

const PARTS = ['Trees', 'Animals', 'Plants', 'Fungi'] as const;
type Part = (typeof PARTS)[number];

const PART_OF: Record<Group, Part> = {
  bird: 'Animals',
  'cold-blooded': 'Animals',
  insect: 'Animals',
  large: 'Animals',
  hunter: 'Animals',
  plant: 'Plants',
  fungus: 'Fungi',
};

function partsOf(forest: readonly PlacedTree[], score: ForestScore): Record<Part, number> {
  const parts: Record<Part, number> = { Trees: 0, Animals: 0, Plants: 0, Fungi: 0 };
  for (const scored of score.trees) {
    const tree = forest.find((placed) => placed.cardId === scored.cardId)!;
    parts.Trees += scored.tree;
    for (const side of SIDES) {
      const guest = tree.guests[side];
      if (guest) parts[PART_OF[GUESTS[guest.kind].group]] += scored.guests[side] ?? 0;
    }
  }
  return parts;
}

function titleOf({ result, seat }: PlayerView, opponent: string): string {
  const winners = result!.winners;
  if (winners.length > 1) return 'A draw';
  return winners[0] === seat ? 'You win' : `${opponent} wins`;
}

export function ResultSheet({ view, opponent, onPlayAgain, onLook, onHome }: Props) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);

  const players = [
    { name: 'You', forest: view.forest, score: view.score },
    { name: opponent.name, forest: view.others[0]!.forest, score: view.others[0]!.score },
  ].map(({ name, forest, score }) => ({
    name,
    total: score.total,
    parts: partsOf(forest, score),
  }));
  const longest = Math.max(1, ...players.flatMap(({ parts }) => Object.values(parts)));

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    event.stopPropagation();
    if (event.key === 'Escape') onLook();
    if (event.key === 'Tab') keepFocusInside(event);
  }

  return (
    <div className={styles.backdrop}>
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="result-title"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id="result-title" className={styles.title}>
          {titleOf(view, sentenceName(opponent))}
        </h2>
        {players.map(({ name, total, parts }, index) => (
          <section key={index} className={styles.player} aria-label={name}>
            <h3>
              {name} <span>{pointsText(total)}</span>
            </h3>
            <ul>
              {PARTS.map((part) => (
                <li key={part}>
                  <span>{part}</span>
                  <span className={styles.track} aria-hidden="true">
                    <span style={{ width: `${(100 * parts[part]) / longest}%` }} />
                  </span>
                  <b>{parts[part]}</b>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <div className={styles.actions}>
          {onPlayAgain && (
            <button ref={first} type="button" className={buttons.go} onClick={onPlayAgain}>
              Play again
            </button>
          )}
          <button
            ref={onPlayAgain ? undefined : first}
            type="button"
            className={buttons.button}
            onClick={onLook}
          >
            Look at the forests
          </button>
          <button type="button" className={buttons.button} onClick={onHome}>
            Home
          </button>
        </div>
      </div>
    </div>
  );
}
