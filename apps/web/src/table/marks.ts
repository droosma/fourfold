import type { CardId, GameEvent, PlacedTree, PlayerIndex } from '@fourfold/engine';

export function freshTree(
  events: readonly GameEvent[],
  seat: PlayerIndex,
  forest: readonly PlacedTree[],
): CardId | null {
  const last = events.findLast((event) => event.type === 'played');
  if (!last || last.player !== seat) return null;
  return last.as.type === 'guest' ? last.as.treeId : (forest.at(-1)?.cardId ?? null);
}

export function newCards(events: readonly GameEvent[], seat: PlayerIndex): Set<CardId> {
  const cards = events.flatMap((event) => {
    if (event.type === 'drew' && event.player === seat) return event.card ? [event.card] : [];
    if (event.type !== 'gained' || event.player !== seat) return [];
    return Array.isArray(event.cards) ? event.cards : [];
  });
  return new Set(cards.map((card) => card.id));
}
