import { GUESTS, TREES } from '@fourfold/engine';
import type { Card, Color, GuestKind, TreeKind } from '@fourfold/engine';
import { guestArt, treeArt } from '../art';
import styles from './CardHalf.module.css';
import { PriceTag } from './PriceTag';
import { bonusText, effectText, GUEST_TEXT, SIDE_TEXT, TREE_TEXT } from './texts';

type Props = {
  card: Card;
  half: 0 | 1 | null;
  selected: boolean;
  dimmed: boolean;
  onPress?(): void;
};

type Face = {
  art: string;
  name: string;
  points: string;
  side: string;
  price: number;
  color?: Color;
  kind?: TreeKind | GuestKind;
};

function faceOf(card: Card, half: 0 | 1 | null): Face {
  if (card.type === 'tree') {
    const { kind } = card;
    const { price } = TREES[kind];
    return { ...TREE_TEXT[kind], art: treeArt[kind], side: 'a tree', price, color: kind, kind };
  }
  if (half === null) {
    return { ...TREE_TEXT.bare, art: treeArt.bare, side: 'a tree', price: 0 };
  }
  const { kind, side, color } = card.halves[half];
  const { price } = GUESTS[kind];
  return { ...GUEST_TEXT[kind], art: guestArt[kind], side: SIDE_TEXT[side], price, color, kind };
}

export function CardHalf({ card, half, selected, dimmed, onPress }: Props) {
  const face = faceOf(card, half);
  const effect = face.kind ? effectText(face.kind) : null;
  const bonus = face.kind ? bonusText(face.kind) : null;
  const className = [styles.half, selected && styles.selected, dimmed && styles.dimmed]
    .filter(Boolean)
    .join(' ');
  const content = (
    <>
      <img src={face.art} alt="" />
      <span className={styles.head}>
        <b>{face.name}</b>
        <span className={styles.meta}>
          <PriceTag price={face.price} color={face.color} />
          {face.side}
        </span>
      </span>
      <span className={styles.text}>{face.points}</span>
      {effect && <span className={styles.text}>{effect}</span>}
      {bonus && <span className={`${styles.text} ${styles.bonus}`}>{bonus}</span>}
      {selected && (
        <span className={styles.check} aria-hidden={onPress ? true : undefined}>
          ✓
        </span>
      )}
    </>
  );
  if (!onPress) return <div className={className}>{content}</div>;
  return (
    <button type="button" className={className} aria-pressed={selected} onClick={onPress}>
      {content}
    </button>
  );
}
