import type { CardId } from './cards';
import { GUESTS } from './species';
import type { Group, GuestKind, Side, TreeKind } from './species';

export type PlacedGuest = { cardId: CardId; kind: GuestKind };
export type PlacedTree = {
  cardId: CardId;
  kind: TreeKind | 'bare';
  guests: Partial<Record<Side, PlacedGuest>>;
};
export type Forest = readonly PlacedTree[];

export const SIDES: readonly Side[] = ['above', 'below', 'left', 'right'];

export function growTree(
  forest: Forest,
  treeId: CardId,
  side: Side,
  guest: PlacedGuest,
): PlacedTree[] {
  return forest.map((tree) =>
    tree.cardId === treeId ? { ...tree, guests: { ...tree.guests, [side]: guest } } : tree,
  );
}

export function guestsOn(tree: PlacedTree): PlacedGuest[] {
  return SIDES.flatMap((side) => tree.guests[side] ?? []);
}

export function countGroup(forest: Forest, group: Group): number {
  return forest.flatMap(guestsOn).filter((guest) => GUESTS[guest.kind].group === group).length;
}

export function countGuest(forest: Forest, kind: GuestKind): number {
  return forest.flatMap(guestsOn).filter((guest) => guest.kind === kind).length;
}

export function isFull(tree: PlacedTree): boolean {
  return guestsOn(tree).length === SIDES.length;
}
