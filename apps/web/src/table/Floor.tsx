import type { Card, CardId } from '@fourfold/engine';
import { CardHalf } from '../cards/CardHalf';
import { SmallCard } from '../cards/SmallCard';
import { cardLabel } from '../cards/texts';
import buttons from '../ui/Button.module.css';
import styles from './Cards.module.css';

type Props = { cards: readonly Card[]; focused?: CardId; onPress(cardId: CardId): void };

export function Floor({ cards, focused, onPress }: Props) {
  return (
    <section className={styles.floor} aria-label="Forest floor">
      {cards.length === 0 && <p className={styles.none}>Nothing on the forest floor</p>}
      {cards.map((card) => (
        <SmallCard
          key={card.id}
          card={card}
          state="plain"
          autoFocus={card.id === focused}
          onPress={() => onPress(card.id)}
        />
      ))}
    </section>
  );
}

type FloorCardProps = { card: Card; canTake: boolean; onTake(): void; onBack(): void };

export function FloorCard({ card, canTake, onTake, onBack }: FloorCardProps) {
  const halves = card.type === 'tree' ? ([0] as const) : ([0, 1] as const);
  return (
    <section className={styles.large} aria-label={cardLabel(card)}>
      <div className={styles.halves}>
        {halves.map((half) => (
          <CardHalf key={half} card={card} half={half} selected={false} dimmed={false} />
        ))}
      </div>
      <div className={styles.actions}>
        <button type="button" className={buttons.button} onClick={onBack} autoFocus>
          Back
        </button>
        <button type="button" className={styles.take} disabled={!canTake} onClick={onTake}>
          Take this card
        </button>
      </div>
    </section>
  );
}
