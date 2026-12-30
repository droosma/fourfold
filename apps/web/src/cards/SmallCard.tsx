import { colorsOf, GUESTS, TREES } from '@fourfold/engine';
import type { Card } from '@fourfold/engine';
import { guestArt, treeArt } from '../art';
import { PriceTag } from './PriceTag';
import styles from './SmallCard.module.css';
import { cardLabel } from './texts';

export type SmallCardState = 'plain' | 'selected' | 'paying' | 'match' | 'new';

type Props = { card: Card; state: SmallCardState; autoFocus?: boolean; onPress(): void };

const STATE_WORDS: Record<SmallCardState, string | null> = {
  plain: null,
  selected: 'selected',
  paying: 'used to pay',
  match: 'match',
  new: 'new',
};

function colorWords(card: Card): string {
  const colors = colorsOf(card);
  return `${colors.length === 1 ? 'color' : 'colors'} ${colors.join(' and ')}`;
}

function Faces({ card }: { card: Card }) {
  const faces =
    card.type === 'tree'
      ? [{ art: treeArt[card.kind], price: TREES[card.kind].price, color: card.kind }]
      : card.halves.map((half) => ({
          art: guestArt[half.kind],
          price: GUESTS[half.kind].price,
          color: half.color,
        }));
  return faces.map((face, i) => (
    <span key={i} className={styles.face}>
      <img src={face.art} alt="" />
      <span className={styles.price}>
        <PriceTag price={face.price} color={face.color} />
      </span>
    </span>
  ));
}

function layoutOf(card: Card) {
  if (card.type === 'tree') return styles.tree;
  return card.halves[0].side === 'above' ? styles.upright : styles.sideways;
}

export function SmallCard({ card, state, autoFocus, onPress }: Props) {
  const pressed = state === 'selected' || state === 'paying';
  return (
    <button
      type="button"
      className={[styles.card, layoutOf(card), state !== 'plain' && styles[state]]
        .filter(Boolean)
        .join(' ')}
      aria-label={cardLabel(card)}
      aria-description={[colorWords(card), STATE_WORDS[state]].filter(Boolean).join(', ')}
      aria-pressed={pressed}
      autoFocus={autoFocus}
      onClick={onPress}
    >
      <Faces card={card} />
      {state === 'selected' && <span className={styles.frame} data-sign="frame" />}
      {state === 'paying' && <span className={styles.check}>✓</span>}
      {state === 'match' && <span className={styles.label}>Match</span>}
      {state === 'new' && <span className={styles.label}>New</span>}
    </button>
  );
}
