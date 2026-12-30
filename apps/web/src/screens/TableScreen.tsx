import { HAND_LIMIT } from '@fourfold/engine';
import type { CardId } from '@fourfold/engine';
import { useState } from 'react';
import { ForestGrid } from '../forest/ForestGrid';
import type { BotGame } from '../game/useBotGame';
import { botMessage } from '../table/botMessage';
import { Floor, FloorCard } from '../table/Floor';
import { Hand } from '../table/Hand';
import { PlayerTabs } from '../table/PlayerTabs';
import { StatusBar } from '../table/StatusBar';
import styles from './TableScreen.module.css';

type TableProps = { game: BotGame; onHome(): void };

export function TableScreen({ game, onHome }: TableProps) {
  const { view, thinking, recent, act } = game;
  const [tab, setTab] = useState(0);
  const [peeked, setPeeked] = useState<CardId | null>(null);
  const bot = view.others[0]!;
  const forests = [
    { name: 'You', forest: view.forest, score: view.score, cards: view.hand.length },
    { name: 'Bot', forest: bot.forest, score: bot.score, cards: bot.handCount },
  ];
  const shown = forests[tab]!;
  const card = view.floor.find((open) => open.id === peeked);
  const canTake = !view.result && !thinking && view.hand.length < HAND_LIMIT;

  return (
    <div className={styles.screen}>
      <h1 className={styles.title}>Game</h1>
      <PlayerTabs
        players={forests.map(({ name, forest, score, cards }) => ({
          name,
          trees: forest.length,
          cards,
          points: score.total,
        }))}
        chosen={tab}
        onChoose={setTab}
        onHome={onHome}
      />
      <ForestGrid
        forest={shown.forest}
        score={shown.score}
        empty={tab === 0 ? undefined : 'The bot has no trees yet.'}
        onPress={() => {}}
      />
      <p className={styles.message} role="status">
        {botMessage(recent, bot.seat)}
      </p>
      <div className={styles.middle}>
        {card ? (
          <FloorCard
            card={card}
            canTake={canTake}
            onTake={() => {
              act({ type: 'draw', source: 'floor', cardId: card.id });
              setPeeked(null);
            }}
            onBack={() => setPeeked(null)}
          />
        ) : (
          <>
            <StatusBar
              view={view}
              thinking={thinking}
              onDraw={() => act({ type: 'draw', source: 'pile' })}
              onSwap={() => act({ type: 'swapHand' })}
            />
            <Floor cards={view.floor} onPress={setPeeked} />
          </>
        )}
      </div>
      <Hand cards={view.hand} />
    </div>
  );
}
