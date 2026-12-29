import { createDeck } from '@fourfold/engine';
import type { Card, GuestKind, TreeKind } from '@fourfold/engine';

export function cardWith(kind: TreeKind | GuestKind): Card {
  const card = createDeck().cards.find((c) =>
    c.type === 'tree' ? c.kind === kind : c.halves.some((half) => half.kind === kind),
  );
  if (!card) throw new Error(`no card with ${kind}`);
  return card;
}

export function cardById(id: string): Card {
  const card = createDeck().cards.find((c) => c.id === id);
  if (!card) throw new Error(`no card ${id}`);
  return card;
}
