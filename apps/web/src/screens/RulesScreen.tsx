import { FLOOR_LIMIT, FROST_CARDS, GUESTS, HAND_LIMIT, TREES } from '@fourfold/engine';
import type { Group, GuestKind, Side, TreeKind } from '@fourfold/engine';
import { guestArt, treeArt } from '../art';
import { PriceTag } from '../cards/PriceTag';
import { bonusText, effectText, GUEST_TEXT, SIDE_TEXT, TREE_TEXT } from '../cards/texts';
import buttons from '../ui/Button.module.css';
import styles from './RulesScreen.module.css';

const GROUP_TEXT: Record<Group, string> = {
  bird: 'bird',
  plant: 'plant',
  'cold-blooded': 'cold-blooded animal',
  fungus: 'fungus',
  insect: 'insect',
  large: 'large animal',
  hunter: 'hunter',
};

const EXAMPLE: readonly [Side, GuestKind][] = [
  ['above', 'nuthatch'],
  ['left', 'elk'],
  ['right', 'hawkmoth'],
  ['below', 'newt'],
];

const sidesText = (sides: readonly Side[]) =>
  sides.length > 1 ? 'left or right' : SIDE_TEXT[sides[0]!];

function Example() {
  return (
    <figure className={styles.example}>
      <div className={styles.cross}>
        {EXAMPLE.map(([side, kind]) => (
          <span key={side} className={styles[side]}>
            <img src={guestArt[kind]} alt="" />
            {GUEST_TEXT[kind].name}
          </span>
        ))}
        <img className={styles.middle} src={treeArt.hornbeam} alt="" />
      </div>
      <figcaption>A tree with a guest on each of its four sides.</figcaption>
    </figure>
  );
}

type SpeciesProps = {
  kind: TreeKind | GuestKind;
  art: string;
  name: string;
  points: string;
  about?: string;
};

function Species({ kind, art, name, points, about }: SpeciesProps) {
  const tree = Object.hasOwn(TREES, kind);
  const { price } = tree ? TREES[kind as TreeKind] : GUESTS[kind as GuestKind];
  const effect = effectText(kind);
  const bonus = bonusText(kind);
  return (
    <li className={styles.species}>
      <img src={art} alt="" />
      <div>
        <h3>{name}</h3>
        <p className={styles.meta}>
          <PriceTag price={price} color={tree ? (kind as TreeKind) : undefined} />
          {about}
        </p>
        <p>{points}</p>
        {effect && <p>{effect}</p>}
        {bonus && <p className={styles.bonus}>{bonus}</p>}
      </div>
    </li>
  );
}

export function RulesScreen({ onBack }: { onBack(): void }) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <button type="button" className={buttons.button} onClick={onBack}>
          Back
        </button>
        <h1>How to play</h1>
      </header>

      <h2>Your forest</h2>
      <p>
        Grow a row of trees and let animals, plants and fungi live on them. They are the guests of a
        tree. The most points at the end wins; equal points is a draw.
      </p>
      <Example />

      <h2>Your turn</h2>
      <p>Do one of these two things.</p>
      <ul>
        <li>
          <b>Draw 2 cards</b>, from the pile or from the forest floor, where cards lie open for both
          players. Your hand holds at most {HAND_LIMIT} cards.
        </li>
        <li>
          <b>Play 1 card.</b> Pay its price with that many other cards from your hand. They go to
          the forest floor.
        </li>
      </ul>
      <p>
        A tree starts a new place in your row, and the top card of the pile goes to the forest
        floor. A guest card shows two guests. You play one of them on a free side of your tree, the
        side that this guest asks for. The other one no longer counts.
      </p>
      <div className={styles.bare}>
        <img src={treeArt.bare} alt="" />
        <p>
          You can also play any card face down as a <b>bare tree</b>. It is free and has four free
          sides, but no kind and no points, and it puts no card on the forest floor.
        </p>
      </div>

      <h2>Extras</h2>
      <p>
        Some cards give you something at once or for the rest of the game. Each tree and each guest
        also has a color. When all the cards you paid with have that color, you get the match bonus
        of the card. You may skip an effect or a bonus. Cards you get this way come from the pile.
      </p>
      <p>When the forest floor holds {FLOOR_LIMIT} cards after a play, it is cleared.</p>

      <h2>Start and end</h2>
      <p>
        The first player gets 6 cards, the other one 7. A first hand without a tree may be swapped
        once, and you still take your turn.
      </p>
      <p>
        {FROST_CARDS} frost cards are in the lower part of the pile. The game ends at once when the
        last of them comes out. Then the points of every tree and guest are counted.
      </p>

      <h2>Trees</h2>
      <ul className={styles.list}>
        {(Object.keys(TREES) as TreeKind[]).map((kind) => (
          <Species key={kind} kind={kind} art={treeArt[kind]} {...TREE_TEXT[kind]} />
        ))}
      </ul>

      <h2>Animals, plants and fungi</h2>
      <ul className={styles.list}>
        {(Object.keys(GUESTS) as GuestKind[]).map((kind) => (
          <Species
            key={kind}
            kind={kind}
            art={guestArt[kind]}
            {...GUEST_TEXT[kind]}
            about={`${GROUP_TEXT[GUESTS[kind].group]}, ${sidesText(GUESTS[kind].sides)}`}
          />
        ))}
      </ul>
    </div>
  );
}
