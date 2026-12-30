import { SIDES } from '@fourfold/engine';
import type { CardId, ForestScore, PlacedTree, Side } from '@fourfold/engine';
import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { guestArt, treeArt } from '../art';
import { GUEST_TEXT, pointsText, SIDE_TEXT, TREE_TEXT } from '../cards/texts';
import styles from './TreeSheet.module.css';

type Props = {
  forest: readonly PlacedTree[];
  score: ForestScore;
  treeId: CardId;
  onStep(delta: -1 | 1): void;
  onClose(): void;
};

function Place({ tree, side, points }: { tree: PlacedTree; side: Side; points: number }) {
  const guest = tree.guests[side];
  const place = `${styles.place} ${styles[side]}`;
  if (!guest) {
    return <div className={`${place} ${styles.free}`}>Free place {SIDE_TEXT[side]}</div>;
  }
  const text = GUEST_TEXT[guest.kind];
  return (
    <div className={place} role="group" aria-label={`${text.name} ${SIDE_TEXT[side]}`}>
      <img src={guestArt[guest.kind]} alt="" />
      <b>{text.name}</b>
      <span>{text.points}</span>
      <em>{pointsText(points)}</em>
    </div>
  );
}

function keepFocusInside(event: KeyboardEvent<HTMLElement>) {
  const buttons = [...event.currentTarget.querySelectorAll('button')];
  const edge = event.shiftKey ? buttons[0] : buttons.at(-1);
  const other = event.shiftKey ? buttons.at(-1) : buttons[0];
  if (document.activeElement !== edge && document.activeElement !== event.currentTarget) return;
  event.preventDefault();
  other?.focus();
}

export function TreeSheet({ forest, score, treeId, onStep, onClose }: Props) {
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = document.activeElement;
    close.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  const tree = forest.find((placed) => placed.cardId === treeId);
  const points = score.trees.find((scored) => scored.cardId === treeId);
  if (!tree || !points) return null;
  const text = TREE_TEXT[tree.kind];

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    event.stopPropagation();
    if (event.key === 'Escape') onClose();
    if (event.key === 'Tab') keepFocusInside(event);
  }

  return (
    <div
      className={styles.backdrop}
      data-sign="backdrop"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={text.name}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <header className={styles.header}>
          <button
            type="button"
            className={styles.control}
            aria-label="Previous tree"
            onClick={() => onStep(-1)}
          >
            ‹
          </button>
          <div aria-live="polite">
            <h2>{text.name}</h2>
            <p>{pointsText(points.total)} with its guests</p>
          </div>
          <button
            type="button"
            className={styles.control}
            aria-label="Next tree"
            onClick={() => onStep(1)}
          >
            ›
          </button>
          <button
            ref={close}
            type="button"
            className={styles.control}
            aria-label="Close"
            onClick={onClose}
          >
            ✕
          </button>
        </header>
        <div className={styles.cross}>
          {SIDES.map((side) => (
            <Place key={side} tree={tree} side={side} points={points.guests[side] ?? 0} />
          ))}
          <img className={styles.tree} src={treeArt[tree.kind]} alt="" />
        </div>
        <p className={styles.own}>
          The tree itself: <b>{pointsText(points.tree)}</b>. Card text: {text.points}.
        </p>
      </div>
    </div>
  );
}
