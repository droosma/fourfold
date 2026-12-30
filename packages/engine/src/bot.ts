import type { Action } from './actions';
import type { Card, CardId } from './cards';
import { countGuest, SIDES } from './forest';
import type { Forest, PlacedTree } from './forest';
import { isMatch, priceOf } from './moves';
import type { PlayAction } from './play';
import { createRng, randomInt, shuffle } from './rng';
import type { Rng } from './rng';
import { scoreForest } from './scoring';
import { GUESTS, TREES } from './species';
import type { PlayerView } from './view';

export type BotLevel = 'easy' | 'normal' | 'hard';

const HAND_LIMIT = 10;
const FLOOR_LIMIT = 10;
const LASTING_PRICE = 2;

const CARD_VALUE = 1.3;
const TURN_VALUE = 3;
const TREE_VALUE = 4;
const WANTED_FREE_SIDES = 5;
const MOREL_VALUE = 4;
const PLAY_THRESHOLD = 2.2;
const FLOOR_THRESHOLD = 2;

const LAST_ROUND_FROST = 2;
const LAST_ROUND_CARD_VALUE = 0.8;
const LAST_ROUND_THRESHOLD = 2;
const SYNERGY_WEIGHT = 0.6;
const SYNERGY_CARDS = 4;
const SYNERGY_CANDIDATES = 8;
const GIFT_WEIGHT = 0.6;
const GIFT_FREE_WORTH = 2;

type Table = { forest: Forest; other: Forest };
type Face = { card: Card; as: PlayAction['as'] };
type Candidate = Face & { after: PlacedTree[]; paid: Card[]; value: number };

const scoreOf = (forest: Forest, other: Forest) => scoreForest(forest, [other]).total;

const freeSides = (forest: Forest) =>
  forest.reduce(
    (free, tree) => free + SIDES.length - SIDES.filter((side) => tree.guests[side]).length,
    0,
  );

const newTreeValue = (forest: Forest) => (freeSides(forest) < WANTED_FREE_SIDES ? TREE_VALUE : 0);

function facesOf(card: Card, forest: Forest): Face[] {
  const bare: Face = { card, as: { type: 'bare' } };
  if (card.type === 'tree') return [{ card, as: { type: 'tree' } }, bare];
  const guests = ([0, 1] as const).flatMap((half) =>
    forest
      .filter((tree) => !tree.guests[card.halves[half].side])
      .map((tree): Face => ({ card, as: { type: 'guest', half, treeId: tree.cardId } })),
  );
  return [...guests, bare];
}

function placed({ card, as }: Face, forest: Forest): PlacedTree[] {
  if (as.type === 'guest' && card.type === 'guests') {
    const { kind, side } = card.halves[as.half];
    return forest.map((tree) =>
      tree.cardId === as.treeId
        ? { ...tree, guests: { ...tree.guests, [side]: { cardId: card.id, kind } } }
        : tree,
    );
  }
  if (as.type === 'tree' && card.type === 'tree') {
    return [...forest, { cardId: card.id, kind: card.kind, guests: {} }];
  }
  return [...forest, { cardId: 'bare-next', kind: 'bare', guests: {} }];
}

/** What a card could add to a forest later, after its price. */
function worthOf(card: Card, { forest, other }: Table): number {
  const open: PlacedTree = { cardId: 'open', kind: 'bare', guests: {} };
  const hosts = card.type === 'guests' ? [...forest, open] : forest;
  const before = scoreOf(hosts, other);
  const faces = facesOf(card, hosts).filter((face) => face.as.type !== 'bare');
  return Math.max(
    0,
    ...faces.map((face) => {
      const tree = face.as.type === 'tree' ? TREE_VALUE / 2 : 0;
      return scoreOf(placed(face, hosts), other) - before + tree - priceOf(card, face.as);
    }),
  );
}

function faceRules({ card, as }: Face) {
  if (as.type === 'tree' && card.type === 'tree') return TREES[card.kind];
  if (as.type === 'guest' && card.type === 'guests') return GUESTS[card.halves[as.half].kind];
  return null;
}

function extrasOf(face: Face, view: PlayerView, paid: readonly Card[]): number {
  const rules = faceRules(face);
  if (!rules) return 0;
  const matched = isMatch(face.card, face.as, paid);
  const bonusCards = matched && rules.bonus?.type === 'cards' ? rules.bonus.count : 0;
  const morels = rules.price >= LASTING_PRICE ? countGuest(view.forest, 'morel') : 0;
  const room = HAND_LIMIT - (view.hand.length - 1 - paid.length);
  const gained = Math.min(rules.draw + bonusCards + morels, room);
  const turn = matched && rules.bonus?.type === 'turn' ? TURN_VALUE : 0;
  const { card, as } = face;
  const isMorel =
    as.type === 'guest' && card.type === 'guests' && card.halves[as.half].kind === 'morel';
  return gained * CARD_VALUE + turn + (isMorel && view.frost === 0 ? MOREL_VALUE : 0);
}

function paymentFor(
  face: Face,
  view: PlayerView,
  level: BotLevel,
  keep: ReadonlyMap<CardId, number>,
  rng: Rng,
): Card[] | null {
  const price = priceOf(face.card, face.as);
  const others = view.hand.filter((held) => held.id !== face.card.id);
  if (others.length < price) return null;
  if (level === 'easy') return shuffle(others, rng).slice(0, price);

  const cheapest = [...others].sort((a, b) => keep.get(a.id)! - keep.get(b.id)!);
  const matching = cheapest.filter((held) => isMatch(face.card, face.as, [held]));
  if (faceRules(face)?.bonus && price > 0 && matching.length >= price) {
    return matching.slice(0, price);
  }
  return cheapest.slice(0, price);
}

function candidatesFor(view: PlayerView, level: BotLevel, rng: Rng): Candidate[] {
  const other = view.others[0]?.forest ?? [];
  const mine: Table = { forest: view.forest, other };
  const theirs: Table = { forest: other, other: view.forest };
  const gifts = new Map(
    view.hand.map((card) => [card.id, level === 'hard' ? worthOf(card, theirs) : 0]),
  );
  const keep = new Map(
    view.hand.map((card) => [card.id, worthOf(card, mine) + gifts.get(card.id)! / 2]),
  );
  const lastRound = level === 'hard' && view.frost >= LAST_ROUND_FROST;
  const cardValue = lastRound ? LAST_ROUND_CARD_VALUE : CARD_VALUE;
  const otherScore = view.others[0]?.score.total ?? 0;

  return view.hand
    .flatMap((card) => facesOf(card, view.forest))
    .flatMap((face) => {
      const paid = paymentFor(face, view, level, keep, rng);
      if (!paid) return [];
      const after = placed(face, view.forest);
      const floorStays = view.floor.length + paid.length < FLOOR_LIMIT;
      const gift = floorStays
        ? paid.reduce(
            (total, held) => total + Math.max(0, gifts.get(held.id)! - GIFT_FREE_WORTH),
            0,
          )
        : 0;
      const value =
        scoreOf(after, other) -
        view.score.total -
        (scoreOf(other, after) - otherScore) -
        paid.length * cardValue +
        extrasOf(face, view, paid) +
        (after.length > view.forest.length ? newTreeValue(view.forest) : 0) -
        gift * GIFT_WEIGHT;
      return [{ ...face, after, paid, value }];
    });
}

function potential(cards: readonly Card[], table: Table): number {
  return cards
    .map((card) => worthOf(card, table))
    .sort((a, b) => b - a)
    .slice(0, SYNERGY_CARDS)
    .reduce((total, worth) => total + worth, 0);
}

function withSynergy(candidates: Candidate[], view: PlayerView): Candidate[] {
  const other = view.others[0]?.forest ?? [];
  return [...candidates]
    .sort((a, b) => b.value - a.value)
    .slice(0, SYNERGY_CANDIDATES)
    .map((candidate) => {
      const rest = view.hand.filter(
        (held) => held.id !== candidate.card.id && !candidate.paid.includes(held),
      );
      const gain =
        potential(rest, { forest: candidate.after, other }) -
        potential(rest, { forest: view.forest, other });
      return { ...candidate, value: candidate.value + gain * SYNERGY_WEIGHT };
    });
}

const bestOf = (candidates: readonly Candidate[]) =>
  candidates.reduce((best, next) => (next.value > best.value ? next : best));

const playOf = ({ card, as, paid }: Candidate): Action => ({
  type: 'play',
  cardId: card.id,
  as,
  pay: paid.map((held) => held.id),
});

const cheapestPrice = (card: Card) =>
  card.type === 'tree'
    ? TREES[card.kind].price
    : Math.min(...card.halves.map((half) => GUESTS[half.kind].price));

function drawOf(view: PlayerView): Action {
  const table: Table = { forest: view.forest, other: view.others[0]?.forest ?? [] };
  let wanted: { cardId: CardId; worth: number } | null = null;
  for (const card of view.floor) {
    const soon = cheapestPrice(card) <= view.hand.length + 1;
    const worth = soon ? worthOf(card, table) : 0;
    if (worth > (wanted?.worth ?? FLOOR_THRESHOLD)) wanted = { cardId: card.id, worth };
  }
  return wanted
    ? { type: 'draw', source: 'floor', cardId: wanted.cardId }
    : { type: 'draw', source: 'pile' };
}

/** Deterministic: the same view, level and seed give the same action. */
export function chooseAction(view: PlayerView, level: BotLevel, seed: string): Action {
  if (view.step === 'second-draw') return drawOf(view);
  if (view.canSwap) return { type: 'swapHand' };

  const rng = createRng(`${seed}:${view.turn}`);
  const mustPlay = view.hand.length >= HAND_LIMIT;
  const candidates = candidatesFor(view, level, rng);

  if (level === 'easy') {
    const positive = candidates.filter((candidate) => candidate.value > 0);
    if (positive.length > 0) return playOf(positive[randomInt(rng, positive.length)]!);
    return mustPlay ? playOf(bestOf(candidates)) : drawOf(view);
  }

  const lastRound = level === 'hard' && view.frost >= LAST_ROUND_FROST;
  const weighed = level === 'hard' && !lastRound ? withSynergy(candidates, view) : candidates;
  const best = weighed.length > 0 ? bestOf(weighed) : null;
  const threshold = lastRound ? LAST_ROUND_THRESHOLD : PLAY_THRESHOLD;
  if (best && (mustPlay || best.value > threshold)) return playOf(best);
  return drawOf(view);
}
