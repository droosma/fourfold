import type { Action, Card } from '@fourfold/engine';
import { useEffect } from 'react';
import { CardHalf } from '../cards/CardHalf';
import { cardLabel, SIDE_TEXT } from '../cards/texts';
import cards from './Cards.module.css';
import styles from './PlayPanel.module.css';
import { priceFor, sideOf } from './usePlay';
import type { Play, PlayDraft } from './usePlay';

type Props = { card: Card; play: Play; onPlay(action: Action): void };

function lineOf(card: Card, draft: PlayDraft, { missing, match }: Play): string {
  const side = sideOf(card, draft.choice);
  const price = priceFor(card, draft.choice);
  switch (missing) {
    case 'half':
      return 'Pick a half to play';
    case 'tree':
      return `Tap a tree with a free place ${SIDE_TEXT[side!]}`;
    case 'no-free-side':
      return `No tree has a free place ${SIDE_TEXT[side!]}`;
    case 'too-few-cards':
      return 'You do not have enough cards to pay';
    case 'payment': {
      const need = price - draft.pay.length;
      const more = draft.pay.length > 0 ? 'more ' : '';
      return `Pay: tap ${need} ${more}card${need === 1 ? '' : 's'} in your hand`;
    }
    case null:
      if (draft.choice === 'bare') return 'Face down, as a bare tree';
      if (price === 0) return 'Free';
      if (match === null) return 'Paid';
      return match ? 'Paid with a match' : 'Paid, no match';
  }
}

export function PlayPanel({ card, play, onPlay }: Props) {
  const { draft, action, choose, cancel } = play;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cancel]);

  if (!draft) return null;
  const halves = card.type === 'tree' ? (['tree'] as const) : ([0, 1] as const);
  return (
    <section className={cards.large} aria-label={`Play ${cardLabel(card)}`}>
      <div className={cards.halves}>
        {halves.map((half) => (
          <CardHalf
            key={half}
            card={card}
            half={half === 'tree' ? null : half}
            selected={draft.choice === half}
            dimmed={draft.choice !== null && draft.choice !== half}
            onPress={() => choose(half)}
          />
        ))}
      </div>
      <div className={styles.actions}>
        <button type="button" className={styles.cancel} aria-label="Cancel" onClick={cancel}>
          ✕
        </button>
        <p aria-live="polite">{lineOf(card, draft, play)}</p>
        <button
          type="button"
          className={styles.bare}
          aria-pressed={draft.choice === 'bare'}
          onClick={() => choose('bare')}
        >
          Face down
        </button>
        <button
          type="button"
          className={styles.play}
          disabled={!action}
          onClick={() => action && onPlay(action)}
        >
          Play
        </button>
      </div>
    </section>
  );
}
