import { canAfford, GUESTS, isMatch, openTrees, priceOf, TREES } from '@fourfold/engine';
import type { Action, Card, CardId, PlayerView, PlayAction, Side } from '@fourfold/engine';
import { useState } from 'react';

export type PlayDraft = {
  cardId: CardId;
  choice: 'tree' | 'bare' | 0 | 1 | null;
  treeId: CardId | null;
  pay: CardId[];
};
export type Missing = 'half' | 'tree' | 'payment' | 'no-free-side' | 'too-few-cards';

function asOf(choice: NonNullable<PlayDraft['choice']>, treeId: CardId): PlayAction['as'] {
  if (choice === 'tree' || choice === 'bare') return { type: choice };
  return { type: 'guest', half: choice, treeId };
}

export function sideOf(card: Card, choice: PlayDraft['choice']): Side | null {
  return card.type === 'guests' && typeof choice === 'number' ? card.halves[choice].side : null;
}

export function priceFor(card: Card, choice: PlayDraft['choice']): number {
  return choice === null ? 0 : priceOf(card, asOf(choice, ''));
}

function hasBonus(card: Card, choice: PlayDraft['choice']): boolean {
  if (choice === null || choice === 'bare') return false;
  if (card.type === 'tree') return TREES[card.kind].bonus !== null;
  return typeof choice === 'number' && GUESTS[card.halves[choice].kind].bonus !== null;
}

function missingFrom(view: PlayerView, card: Card, draft: PlayDraft): Missing | null {
  if (draft.choice === null) return 'half';
  const side = sideOf(card, draft.choice);
  if (side && openTrees(view, side).length === 0) return 'no-free-side';
  if (!canAfford(view, card, asOf(draft.choice, ''))) return 'too-few-cards';
  if (side && draft.treeId === null) return 'tree';
  return draft.pay.length < priceFor(card, draft.choice) ? 'payment' : null;
}

export function usePlay(view: PlayerView) {
  const [stored, setStored] = useState<{ turn: number; draft: PlayDraft } | null>(null);
  const open = !view.result && view.current === view.seat && view.step === 'act';
  const draft = open && stored?.turn === view.turn ? stored.draft : null;
  const card = view.hand.find((held) => held.id === draft?.cardId);
  const missing = draft && card ? missingFrom(view, card, draft) : null;

  const payable = missing !== 'no-free-side' && missing !== 'too-few-cards';

  const keep = (next: PlayDraft) => setStored({ turn: view.turn, draft: next });
  const cancel = () => setStored(null);

  function pressHand(id: CardId) {
    const pressed = view.hand.find((held) => held.id === id);
    if (!open || !pressed) return;
    if (draft?.cardId === id) return cancel();
    const price = draft && card && payable ? priceFor(card, draft.choice) : 0;
    if (!draft || price === 0) {
      const choice = pressed.type === 'tree' ? 'tree' : null;
      return keep({ cardId: id, choice, treeId: null, pay: [] });
    }
    if (draft.pay.includes(id)) keep({ ...draft, pay: draft.pay.filter((paid) => paid !== id) });
    else if (draft.pay.length < price) keep({ ...draft, pay: [...draft.pay, id] });
  }

  function choose(choice: PlayDraft['choice']) {
    if (draft && draft.choice !== choice) keep({ ...draft, choice, treeId: null, pay: [] });
  }

  function pressTree(id: CardId) {
    const side = card && draft ? sideOf(card, draft.choice) : null;
    if (draft && side && openTrees(view, side).includes(id)) keep({ ...draft, treeId: id });
  }

  const action: Action | null =
    draft && draft.choice !== null && missing === null
      ? {
          type: 'play',
          cardId: draft.cardId,
          as: asOf(draft.choice, draft.treeId ?? ''),
          pay: draft.pay,
        }
      : null;

  const match =
    draft && card && draft.choice !== null && hasBonus(card, draft.choice)
      ? isMatch(
          card,
          asOf(draft.choice, ''),
          view.hand.filter((held) => draft.pay.includes(held.id)),
        )
      : null;

  const matches = (other: Card): boolean =>
    !!draft &&
    !!card &&
    payable &&
    other.id !== card.id &&
    draft.choice !== null &&
    priceFor(card, draft.choice) > 0 &&
    isMatch(card, asOf(draft.choice, ''), [other]);

  return { open, draft, missing, action, match, matches, pressHand, choose, pressTree, cancel };
}

export type Play = ReturnType<typeof usePlay>;
