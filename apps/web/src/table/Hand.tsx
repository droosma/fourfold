import type { Card } from '@fourfold/engine';
import { SmallCard } from '../cards/SmallCard';
import styles from './Cards.module.css';

export function Hand({ cards }: { cards: readonly Card[] }) {
  return (
    <section className={styles.hand} aria-label="Your hand">
      {cards.map((card) => (
        <SmallCard key={card.id} card={card} state="plain" onPress={() => {}} />
      ))}
    </section>
  );
}
