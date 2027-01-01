import { canDraw, openTrees } from '@fourfold/engine';
import type { Card, CardId } from '@fourfold/engine';
import { useEffect, useState } from 'react';
import { ForestGrid } from '../forest/ForestGrid';
import { TreeSheet } from '../forest/TreeSheet';
import type { SmallCardState } from '../cards/SmallCard';
import { Floor, FloorCard } from '../table/Floor';
import { Hand } from '../table/Hand';
import { freshTree, newCards } from '../table/marks';
import { ConnectionBanner } from '../table/ConnectionBanner';
import { opponentMessage } from '../table/opponentMessage';
import { PlayerTabs } from '../table/PlayerTabs';
import { PlayPanel } from '../table/PlayPanel';
import { StatusBar } from '../table/StatusBar';
import { TableMenu } from '../table/TableMenu';
import { sentenceName } from '../table/tableGame';
import type { TableGame } from '../table/tableGame';
import { TurnTimer } from '../table/TurnTimer';
import { usePlay } from '../table/usePlay';
import { ResultSheet } from './ResultSheet';
import styles from './TableScreen.module.css';

type TableProps = {
  game: TableGame;
  /** A line that takes the place of what the opponent did. */
  notice?: string;
  onHome(): void;
  onPlayAgain?(): void;
};

export function TableScreen({ game, notice, onHome, onPlayAgain }: TableProps) {
  const { view, opponent, waiting, recent, act, online } = game;
  const name = sentenceName(opponent);
  const [tab, setTab] = useState(0);
  const [peeked, setPeeked] = useState<CardId | null>(null);
  const [returnTo, setReturnTo] = useState<CardId | 'draw' | null>(null);
  const [openedTree, setOpenedTree] = useState<CardId | null>(null);
  const [looking, setLooking] = useState(false);
  const play = usePlay(view);
  const { draft } = play;
  const other = view.others[0]!;
  const forests = [
    { name: 'You', forest: view.forest, score: view.score, cards: view.hand.length },
    { name: opponent.name, forest: other.forest, score: other.score, cards: other.handCount },
  ];
  const shown = forests[tab]!;
  const got = newCards(recent, view.seat);
  const card = view.floor.find((open) => open.id === peeked);
  const drafted = view.result ? undefined : view.hand.find((held) => held.id === draft?.cardId);
  const target = targetOf();
  const result = looking ? null : view.result;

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
        menu={
          online && (
            <TableMenu
              gameId={online.gameId}
              opponent={opponent.name}
              pace={online.pace}
              over={view.result !== null}
              blocked={!online.connected || online.pending}
              onHome={onHome}
              onResign={online.resign}
            />
          )
        }
      />
      {online && !view.result && <ConnectionBanner online={online} opponent={name} />}
      <ForestGrid
        forest={shown.forest}
        score={shown.score}
        empty={tab === 0 ? undefined : `${name} has no trees yet.`}
        target={target}
        fresh={freshTree(recent, tab === 0 ? view.seat : other.seat, shown.forest)}
        onPress={target ? play.pressTree : setOpenedTree}
      />
      <p className={styles.message} role="status">
        {notice ?? opponentMessage(recent, other.seat, opponent)}
      </p>
      {online && !view.result && online.turnEndsAt !== null && (
        <TurnTimer
          pace={online.pace}
          endsAt={online.turnEndsAt}
          mine={!waiting}
          opponent={name}
          blocked={!online.connected || online.pending}
          onClaim={online.claim}
        />
      )}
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
            canTake={canDraw(view)}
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
              opponent={name}
              waiting={waiting}
              focusDraw={returnTo === 'draw' && openedTree === null && !result}
              onDraw={() => act({ type: 'draw', source: 'pile' })}
              onSwap={() => act({ type: 'swapHand' })}
              onResult={looking ? () => setLooking(false) : undefined}
            />
            <Floor cards={view.floor} focused={returnTo ?? undefined} onPress={setPeeked} />
          </>
        )}
      </div>
      <Hand cards={view.hand} stateOf={stateOf} onPress={pressHand} />
      {openedTree !== null && !result && (
        <TreeSheet
          forest={shown.forest}
          score={shown.score}
          treeId={openedTree}
          onStep={stepTree}
          onClose={() => setOpenedTree(null)}
        />
      )}
      {result && (
        <ResultSheet
          game={game}
          result={result}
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
