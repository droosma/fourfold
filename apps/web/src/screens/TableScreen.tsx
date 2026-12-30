import { HAND_LIMIT, openTrees } from '@fourfold/engine';
import type { Card, CardId } from '@fourfold/engine';
import { useEffect, useState } from 'react';
import { ForestGrid } from '../forest/ForestGrid';
import { TreeSheet } from '../forest/TreeSheet';
import type { BotGame } from '../game/useBotGame';
import type { SmallCardState } from '../cards/SmallCard';
import { botMessage } from '../table/botMessage';
import { Floor, FloorCard } from '../table/Floor';
import { Hand } from '../table/Hand';
import { freshTree, newCards } from '../table/marks';
import { PlayerTabs } from '../table/PlayerTabs';
import { PlayPanel } from '../table/PlayPanel';
import { StatusBar } from '../table/StatusBar';
import { usePlay } from '../table/usePlay';
import { ResultSheet } from './ResultSheet';
import styles from './TableScreen.module.css';

type TableProps = { game: BotGame; onHome(): void; onPlayAgain(): void };

export function TableScreen({ game, onHome, onPlayAgain }: TableProps) {
  const { view, thinking, recent, act } = game;
  const [tab, setTab] = useState(0);
  const [peeked, setPeeked] = useState<CardId | null>(null);
  const [returnTo, setReturnTo] = useState<CardId | 'draw' | null>(null);
  const [openedTree, setOpenedTree] = useState<CardId | null>(null);
  const [looking, setLooking] = useState(false);
  const play = usePlay(view);
  const { draft } = play;
  const bot = view.others[0]!;
  const forests = [
    { name: 'You', forest: view.forest, score: view.score, cards: view.hand.length },
    { name: 'Bot', forest: bot.forest, score: bot.score, cards: bot.handCount },
  ];
  const shown = forests[tab]!;
  const got = newCards(recent, view.seat);
  const card = view.floor.find((open) => open.id === peeked);
  const canTake = !view.result && !thinking && view.hand.length < HAND_LIMIT;
  const drafted = view.result ? undefined : view.hand.find((held) => held.id === draft?.cardId);
  const showResult = view.result !== null && !looking;
  const target = targetOf();

  if (peeked !== null && !card) closeFloorCard('draw');

  useEffect(() => {
    if (!card && !drafted) setReturnTo(null);
  }, [card, drafted]);

  function closeFloorCard(focus: CardId | 'draw' | null) {
    setPeeked(null);
    setReturnTo(focus);
  }

  function targetOf() {
    if (tab !== 0 || drafted?.type !== 'guests' || typeof draft?.choice !== 'number') {
      return undefined;
    }
    const { kind, side } = drafted.halves[draft.choice];
    return { side, kind, open: openTrees(view, side), chosen: draft.treeId };
  }

  function stateOf(held: Card): SmallCardState {
    if (held.id === draft?.cardId) return 'selected';
    if (draft?.pay.includes(held.id)) return 'paying';
    if (play.matches(held)) return 'match';
    return !draft && got.has(held.id) ? 'new' : 'plain';
  }

  function stepTree(delta: -1 | 1) {
    const trees = shown.forest;
    const index = trees.findIndex((tree) => tree.cardId === openedTree);
    setOpenedTree(trees[(index + delta + trees.length) % trees.length]!.cardId);
  }

  function pressHand(id: CardId) {
    if (!play.open) return;
    closeFloorCard(null);
    setTab(0);
    play.pressHand(id);
  }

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
        target={target}
        fresh={freshTree(recent, tab === 0 ? view.seat : bot.seat, shown.forest)}
        onPress={target ? play.pressTree : setOpenedTree}
      />
      <p className={styles.message} role="status">
        {botMessage(recent, bot.seat)}
      </p>
      <div className={styles.middle}>
        {drafted ? (
          <PlayPanel
            card={drafted}
            play={{
              ...play,
              choose: (choice) => {
                setTab(0);
                play.choose(choice);
              },
            }}
            onPlay={(action) => {
              act(action);
              play.cancel();
            }}
          />
        ) : card ? (
          <FloorCard
            card={card}
            canTake={canTake}
            onTake={() => {
              act({ type: 'draw', source: 'floor', cardId: card.id });
              closeFloorCard('draw');
            }}
            onBack={() => closeFloorCard(card.id)}
          />
        ) : (
          <>
            <StatusBar
              view={view}
              thinking={thinking}
              focusDraw={returnTo === 'draw' && openedTree === null && !showResult}
              onDraw={() => act({ type: 'draw', source: 'pile' })}
              onSwap={() => act({ type: 'swapHand' })}
              onResult={looking ? () => setLooking(false) : undefined}
            />
            <Floor cards={view.floor} focused={returnTo ?? undefined} onPress={setPeeked} />
          </>
        )}
      </div>
      <Hand cards={view.hand} stateOf={stateOf} onPress={pressHand} />
      {openedTree !== null && !showResult && (
        <TreeSheet
          forest={shown.forest}
          score={shown.score}
          treeId={openedTree}
          onStep={stepTree}
          onClose={() => setOpenedTree(null)}
        />
      )}
      {showResult && (
        <ResultSheet
          view={view}
          onPlayAgain={onPlayAgain}
          onLook={() => {
            closeFloorCard(null);
            setOpenedTree(null);
            setLooking(true);
          }}
          onHome={onHome}
        />
      )}
    </div>
  );
}
