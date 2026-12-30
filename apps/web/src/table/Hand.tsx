import type { Card, CardId } from '@fourfold/engine';
import { SmallCard } from '../cards/SmallCard';
import type { SmallCardState } from '../cards/SmallCard';
import styles from './Cards.module.css';

type Props = {
  cards: readonly Card[];
  stateOf(card: Card): SmallCardState;
  onPress(cardId: CardId): void;
};

export function Hand({ cards, stateOf, onPress }: Props) {
  return (
    <section className={styles.hand} aria-label="Your hand">
      {cards.map((card) => (
        <SmallCard
          key={card.id}
          card={card}
          state={stateOf(card)}
          onPress={() => onPress(card.id)}
        />
      ))}
    </section>
  );
}
