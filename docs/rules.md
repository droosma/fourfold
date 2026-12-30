# Rules of the first version

**Decided** (owner, 2026-12-29) as the start; the numbers may change after people
play. For 2 players, or 1 player
against the bot. The words in bold are the names that the game uses.

## Goal

Grow a **forest**: a row of trees, with animals, plants and fungi living on four
sides of each tree. The player with the most points at the end wins. Equal points
is a draw.

## The deck

82 cards:

| Cards | What is on them |
| --- | --- |
| 30 | one tree: 6 kinds, 5 of each |
| 25 | two guests, one for above and one for below a tree |
| 24 | two guests, one for the left and one for the right of a tree |
| 3 | **frost**: they end the game |

Each tree card and each half has a **price** and a **color**. There are six
colors, one for each kind of tree.

## Start

1. Shuffle all cards without the frost cards. The player who starts gets 6 cards,
   the other player 7. A hand without a tree may be swapped once, in the first
   turn of that player. The old hand leaves the game. The swap does not use the
   turn.
2. The lowest third of the pile gets the frost cards: one on top of that third,
   the other two at random places in it.
3. The **forest floor**, where the cards for both players lie open, starts empty.

## A turn

Do one of these two things:

- **Draw 2 cards.** Take each one from the pile or from the forest floor. The hand
  has at most 10 cards: with 9 cards you draw 1, with 10 you have to play.
- **Play 1 card.** Pay its price with other cards from your hand. They go to the
  forest floor.
  - A **tree** starts a new place in your forest. Then the top card of the pile
    goes to the forest floor.
  - A **guest** goes on a free side of one of your trees: the side that its half
    of the card shows. The other half does not count any more.
  - Any card can be played face down as a **bare tree**. It is free, has four free
    sides, has no kind and no points, and puts no card on the forest floor.

After a card is played, in this order:

1. Its **effect** happens, when it has one.
2. Its **match bonus** happens, when it has one and all cards you paid with have
   its color. One half with that color is enough.
3. With 10 or more cards on the forest floor, they all leave the game.

You may skip an effect or a bonus. Cards that you get this way come from the pile
and stop at 10 cards in hand. "Another turn" is a full turn, directly after this
one.

## The end

A frost card that comes from the pile is laid aside, and the next card takes its
place. The third frost card ends the game at once, also in the middle of a turn.

## Trees

| Tree | Price | Points at the end | Effect | Match bonus |
| --- | --- | --- | --- | --- |
| Scots pine | 1 | 1 for each plant in your forest | | |
| Alder | 1 | 2 | 1 card | |
| Rowan | 2 | 2, and 1 for each bird in your forest | | 2 cards |
| Hornbeam | 3 | 7 | | |
| Aspen | 0 | 1 for each different group among its guests | | |
| Yew | 2 | 9 when all four sides are taken | | another turn |

## Guests above and below

Each one is on 5 cards.

| Guest | Side | Group | Price | Points at the end | Effect | Match bonus |
| --- | --- | --- | --- | --- | --- | --- |
| Nuthatch | above | bird | 1 | 1 for each kind of tree in your forest | | |
| Siskin | above | bird | 0 | 1, or 4 when you have 3 or more siskins | | |
| Raven | above | bird | 2 | 1, or 7 when you have a large animal | | another turn |
| Black stork | above | bird | 2 | 1, and 2 for each cold-blooded animal | | 1 card |
| Mistletoe | above | plant | 0 | 1 for each guest on this tree | | |
| Alpine newt | below | cold-blooded | 1 | 2, or 5 with a plant on the same tree | 1 card | |
| Slow worm | below | cold-blooded | 1 | 2, and 1 for each insect | | |
| Wood anemone | below | plant | 0 | 1 for each plant, at most 4 | | |
| Morel | below | fungus | 2 | 1 | From your next turn: 1 card each time you play a card with a price of 2 or more | |
| Ground beetle | below | insect | 1 | 1, and 2 for each large animal | | |

## Guests on the left and right

Each one is on 8 cards: 4 times on the left and 4 times on the right.

| Guest | Group | Price | Points at the end | Effect | Match bonus |
| --- | --- | --- | --- | --- | --- |
| Elk | large animal | 3 | 7, or 11 on an aspen | | |
| Bison | large animal | 2 | 1 for each tree in your forest, at most 8 | | 2 cards |
| Wildcat | hunter | 2 | 1, 1 for each bird, and 3 with a bird on the same tree | | 1 card |
| Weasel | hunter | 1 | 2 | 1 card | another turn |
| Ivy | plant | 0 | 6 when all four sides of the tree are taken | | |
| Hawk-moth | insect | 1 | 2, or 5 when you have more hawk-moths than the other player | | |

Bare trees count as trees, not as a kind of tree.

## How the numbers were chosen

A throwaway program played thousands of games between two simple players who only
look one turn ahead. In those games each player took about 30 turns and had 5 or 6
trees with 11 or 12 guests, and half of the scores were above 68 points. This
finds cards that are far too strong or too weak. It does not tell whether the game
is fun: people have to play it, and the numbers will change.
