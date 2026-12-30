import type { CardId, ForestScore, GuestKind, PlacedTree, Side } from '@fourfold/engine';
import styles from './ForestGrid.module.css';
import { TreeTile } from './TreeTile';

type Props = {
  forest: readonly PlacedTree[];
  score: ForestScore;
  target?: { side: Side; kind: GuestKind; open: readonly CardId[]; chosen: CardId | null };
  fresh?: CardId | null;
  empty?: string;
  onPress(treeId: CardId): void;
};

function columnsFor(trees: number): number {
  if (trees <= 2) return 2;
  return trees <= 6 ? 3 : 4;
}

export function ForestGrid({
  forest,
  score,
  target,
  fresh,
  empty = 'No trees yet. Play a tree first: guests need a place to live.',
  onPress,
}: Props) {
  const points = new Map(score.trees.map((tree) => [tree.cardId, tree.total]));
  return (
    <section
      className={styles.grid}
      aria-label="Forest"
      style={{ gridTemplateColumns: `repeat(${columnsFor(forest.length)}, minmax(0, 1fr))` }}
    >
      {forest.length === 0 && <p className={styles.empty}>{empty}</p>}
      {forest.map((tree) => (
        <TreeTile
          key={tree.cardId}
          tree={tree}
          points={points.get(tree.cardId) ?? 0}
          target={
            target && {
              side: target.side,
              kind: target.kind,
              open: target.open.includes(tree.cardId),
              chosen: target.chosen === tree.cardId,
            }
          }
          fresh={fresh === tree.cardId}
          onPress={onPress}
        />
      ))}
    </section>
  );
}
