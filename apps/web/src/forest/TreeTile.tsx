import { GUESTS, SIDES } from '@fourfold/engine';
import type { CardId, Group, GuestKind, PlacedTree, Side } from '@fourfold/engine';
import { guestArt, treeArt } from '../art';
import { GUEST_TEXT, pointsText, SIDE_TEXT, TREE_TEXT } from '../cards/texts';
import styles from './TreeTile.module.css';

export type TileTarget = { side: Side; kind: GuestKind; open: boolean; chosen: boolean };

type Props = {
  tree: PlacedTree;
  points: number;
  target?: TileTarget;
  fresh: boolean;
  onPress(treeId: CardId): void;
};

const TINTS: Record<Group, string> = {
  bird: '#8fb4cc',
  plant: '#a9bf6a',
  'cold-blooded': '#c9a25f',
  fungus: '#c9a25f',
  insect: '#9d8bbf',
  large: '#b5734d',
  hunter: '#d9d2c3',
};

function tileLabel(tree: PlacedTree, points: number): string {
  const guests = SIDES.flatMap((side) => {
    const guest = tree.guests[side];
    return guest ? [`${GUEST_TEXT[guest.kind].name.toLowerCase()} ${SIDE_TEXT[side]}`] : [];
  });
  return [
    TREE_TEXT[tree.kind].name,
    pointsText(points),
    ...(guests.length > 0 ? guests : ['no guests']),
  ].join(', ');
}

function GuestPicture({ kind, side, ring }: { kind: GuestKind; side: Side; ring: string }) {
  return (
    <span className={`${styles.guest} ${styles[side]}`} style={{ borderColor: ring }}>
      <img src={guestArt[kind]} alt="" />
    </span>
  );
}

function Place({ tree, side, target }: { tree: PlacedTree; side: Side; target?: TileTarget }) {
  const guest = tree.guests[side];
  if (guest) {
    return <GuestPicture kind={guest.kind} side={side} ring={TINTS[GUESTS[guest.kind].group]} />;
  }
  if (target?.side === side && target.open) {
    if (target.chosen) return <GuestPicture kind={target.kind} side={side} ring="var(--go)" />;
    return (
      <span className={`${styles.plus} ${styles[side]}`} data-sign="plus">
        +
      </span>
    );
  }
  return <span className={`${styles.dot} ${styles[side]}`} data-sign="dot" />;
}

export function TreeTile({ tree, points, target, fresh, onPress }: Props) {
  const className = [
    styles.tile,
    target && !target.open && styles.closed,
    target?.chosen && styles.chosen,
    fresh && !target && styles.fresh,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type="button"
      className={className}
      aria-label={tileLabel(tree, points)}
      aria-description={fresh && !target ? 'changed last' : undefined}
      aria-pressed={target?.open ? target.chosen : undefined}
      disabled={target && !target.open}
      onClick={(event) => {
        event.currentTarget.focus();
        onPress(tree.cardId);
      }}
    >
      <img className={styles.picture} src={treeArt[tree.kind]} alt="" />
      {SIDES.map((side) => (
        <Place key={side} tree={tree} side={side} target={target} />
      ))}
      <span className={styles.points}>{points}</span>
    </button>
  );
}
