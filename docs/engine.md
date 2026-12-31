# The engine

`packages/engine` (`@fourfold/engine`) holds the rules of the game and the bot.
[rules.md](rules.md) tells what the rules are. This page tells how to use the code.

Import from `@fourfold/engine` only. The engine does no input or output and reads no
clock. The same input gives the same result. The exception is `Rng`, which moves on
each time that you use it.

## Short example

```ts
import { applyAction, chooseAction, newGame, viewFor } from '@fourfold/engine';

let state = newGame('some-seed', 0);
const action = chooseAction(viewFor(state, state.current), 'normal', state.seed);
const applied = applyAction(state, state.current, action);
if (applied.ok) state = applied.value.state;
```

`applyAction` does not change the state that you give it. It returns a new state.

## Modules

All files are in `packages/engine/src`.

| File | Content |
| --- | --- |
| `index.ts` | the public interface |
| `result.ts` | `Result`, `ok`, `err` |
| `rng.ts` | the seeded random numbers |
| `species.ts` | the numbers of each tree and guest |
| `cards.ts` | the cards and the deck |
| `forest.ts` | the forest of a player |
| `state.ts` | the game state and a new game |
| `actions.ts` | the actions of a turn |
| `play.ts` | the play of one card |
| `effects.ts` | effects and match bonuses |
| `pile.ts` | the draw from the pile, frost and the end |
| `concede.ts` | the end by a resign or a timeout |
| `scoring.ts` | the points |
| `moves.ts` | help to find legal moves |
| `view.ts` | what one player may see |
| `bot.ts` | the bot |
| `simulate.ts` | a whole game of the bot against itself |
| `balance.ts` | the balance figures |

## Functions

### Results and random numbers

| Function | What it does |
| --- | --- |
| `ok(value)` | makes a successful `Result`: `{ ok: true, value }` |
| `err(error)` | makes a failed `Result`: `{ ok: false, error }` |
| `createRng(seed)` | makes an `Rng` from a text. `rng.next()` gives a number from 0 up to, but not including, 1 |
| `randomInt(rng, below)` | gives a whole number from 0 up to, but not including, `below` |
| `shuffle(items, rng)` | returns a shuffled copy of `items` |

### Cards and forests

| Function | What it does |
| --- | --- |
| `createDeck()` | returns `{ cards, frost }`: the 79 cards with trees and guests, and the 3 frost cards, not shuffled |
| `colorsOf(card)` | gives the colors of a card: one for a tree, one for each half for guests |
| `countGroup(forest, group)` | counts the guests of a group in a forest |
| `countGuest(forest, kind)` | counts the guests of one kind in a forest |
| `isFull(tree)` | tells if all four sides of a tree are taken |
| `scoreForest(forest, others)` | gives the points of a forest. `others` are the forests of the other players |

`scoreForest` returns `{ total, trees }`. Each entry of `trees` has the `cardId`, the
points of the tree (`tree`), the points of each guest by side (`guests`) and the sum
(`total`).

### The game

| Function | What it does |
| --- | --- |
| `newGame(seed, starter)` | deals a new game. `starter` is the seat (0 or 1) that begins |
| `applyAction(state, player, action)` | does one action. It returns a `Result` with `{ state, events }` or an error |
| `concede(state, loser, reason)` | ends the game for the seat `loser`. `reason` is `resign` or `timeout`. The other seat wins, also with fewer points. It returns a `Result` with `{ state, events }`, or `game-over` |
| `takeTop(state)` | takes the top card of the pile and lays frost cards aside. It returns `{ state, card, events }` |
| `viewFor(state, seat)` | gives what the player in `seat` may see |
| `eventsFor(events, seat)` | hides the cards in events that the player in `seat` may not see |

`applyAction` uses `takeTop`. You do not need `takeTop` to run a game. It does not put
the card anywhere. `card` is `null` when the game ends or the pile is empty.

### Moves and the bot

| Function | What it does |
| --- | --- |
| `priceOf(card, as)` | gives the price to play a card in this way. It gives `Infinity` when the card does not fit, for example a tree card as a guest |
| `openTrees(view, side)` | gives the ids of your trees that have this side free |
| `canDraw(view)` | tells if you can draw or take a card now: the game has no result, it is your turn and your hand is not full |
| `canAfford(view, card, as)` | tells if the other cards in your hand are enough for the price. It does not check the free side |
| `isMatch(card, as, paid)` | tells if all cards in `paid` have the color of the played card or half. It is `false` when `paid` is empty, and for a bare tree. It does not check that the card has a match bonus |
| `chooseAction(view, level, seed)` | gives the next action of the bot |
| `playGame(seed, levels, onStep?)` | plays a whole game of two bots. Seat 0 starts. It returns `{ state, actions }` |
| `measureBalance(seeds, levels)` | plays one game for each seed and returns the balance figures |

`playGame` calls `onStep` after each action with `{ before, after, events }`. It throws
an error when the bot chooses an illegal action or a game has no end after 1000 actions.

## Constants

| Constant | Content |
| --- | --- |
| `TREES` | for each tree kind: `price`, `draw` (the effect) and `bonus` (the match bonus) |
| `GUESTS` | the same for each guest kind, and also `group`, `sides` and `lasting` |
| `SIDES` | `above`, `below`, `left`, `right` |
| `HAND_LIMIT` | the largest number of cards in a hand: 10 |
| `FLOOR_LIMIT` | the number of cards that empties the forest floor: 10 |
| `FROST_CARDS` | the number of frost cards. The last one ends the game: 3 |

## State

`GameState` holds all of the game, also the secret parts. It contains only plain data,
so you can save it as JSON.

| Field | Content |
| --- | --- |
| `seed` | the seed of the deck |
| `starter` | the seat that began |
| `current` | the seat that acts now |
| `turn` | the number of the turn, from 1 |
| `step` | `act`, or `second-draw` after the first of two draws |
| `pile` | the pile, the top card first, with the frost cards |
| `floor` | the open cards on the forest floor |
| `frost` | the number of frost cards that came out |
| `players` | two times `{ hand, forest, canSwap }` |
| `result` | `null`, or `{ scores, winners, reason }` when the game ended |

`reason` is `completed` when the third frost card came out, and `resign` or `timeout`
after `concede`. The `scores` are those at the end of the game.

A `forest` is a list of trees. Each tree has a `cardId`, a `kind` (a tree kind or
`bare`) and `guests` by side. The id of a bare tree does not tell which card it is.

A `Card` is a tree card (`{ id, type: 'tree', kind }`) or a guest card
(`{ id, type: 'guests', halves }`). Each half has a `kind`, a `side` and a `color`.

A server must not send the state or the seed to a player. The seed gives the order of
the deck, and card ids tell which cards they are. Send `viewFor` and `eventsFor`.

## Actions

| Action | Meaning |
| --- | --- |
| `{ type: 'swapHand' }` | swap a first hand without a tree. The turn does not end |
| `{ type: 'draw', source: 'pile' }` | draw the top card of the pile |
| `{ type: 'draw', source: 'floor', cardId }` | take a card from the forest floor |
| `{ type: 'play', cardId, as, pay, skip? }` | play a card from the hand |

`as` is one of these:

- `{ type: 'tree' }`
- `{ type: 'bare' }`
- `{ type: 'guest', half: 0 | 1, treeId }`. The half sets the side.

`pay` holds the ids of other cards in the hand, as many as the price. `skip` names the
parts that the player does not want: `effect`, `lasting` (the card from a morel) and
`bonus`.

One turn is one `play`, or two `draw` actions. The turn ends after one draw when the
hand is then full. `swapHand` is only possible as the first action of
the first turn of a player, and it does not use the turn.

The engine checks the rules, not the shape of the input. A server must check that an
action from a client has one of the shapes above before it calls `applyAction`.

## Errors

`applyAction` returns these values in `error`. The state does not change.

| Error | Cause |
| --- | --- |
| `game-over` | the game has a result |
| `not-your-turn` | `player` is not `current` |
| `wrong-step` | `play` or `swapHand` after the first draw |
| `cannot-swap` | the hand has a tree, or the player already swapped, drew or played |
| `hand-full` | a draw with 10 cards in hand |
| `unknown-card` | the card is not in the hand, or not on the forest floor for a draw |
| `wrong-card-type` | a guest card as a tree, or a tree card as a guest |
| `unknown-tree` | `treeId` is not a tree of the player |
| `side-taken` | the side of the tree already has a guest |
| `wrong-payment` | `pay` does not have the right number of different cards from the hand |

## Events

The events tell what one action did, in order.

| Event | Fields | Meaning |
| --- | --- | --- |
| `handSwapped` | `player` | the player swapped the hand |
| `drew` | `player`, `source`, `card` | a draw |
| `played` | `player`, `cardId`, `as`, `paid` | a card was played |
| `turnedUp` | `card` | a tree put the top card of the pile on the forest floor |
| `gained` | `player`, `reason`, `cards` | cards from an `effect`, a morel (`lasting`) or a `bonus` |
| `anotherTurn` | `player` | a match bonus gave another turn |
| `floorCleared` | `count` | the cards on the forest floor left the game |
| `frost` | `count` | a frost card came out |
| `turnEnded` | `player`, `next` | the turn ended |
| `gameEnded` | `result` | the game ended. No `turnEnded` follows. `concede` gives only this event |

`eventsFor` changes only events of the other player:

- `drew` from the pile: `card` is `null`.
- `gained`: `cards` is the number of cards.
- `played` as a bare tree: `cardId` is `null`.

## View

`viewFor(state, seat)` returns a `PlayerView`.

| Field | Content |
| --- | --- |
| `seat`, `current`, `turn`, `step`, `frost`, `floor`, `result` | as in the state |
| `hand`, `forest`, `canSwap` | your own |
| `score` | the points of your forest now |
| `others` | for each other player: `seat`, `handCount`, `forest` and `score` |
| `pileCount` | the number of cards in the pile, with the frost cards |

## The bot

`chooseAction` sees only a `PlayerView`, so it does not know hidden cards. It gives one
action. Call it again while the bot is `current`. The same view, level and seed give
the same action.

The bot swaps a hand whenever it may. On each level it takes a card from the forest
floor when that card is worth enough to it, and else draws from the pile.

| Level | How it plays |
| --- | --- |
| `easy` | plays a random card among those that look useful, and pays with random cards |
| `normal` | plays the card with the best value now, when the value is high enough. It pays with the cards that it needs least, and takes the match bonus when it can |
| `hard` | as `normal`. It also avoids to put cards on the forest floor that help the other player, and looks at what the rest of the hand can add later. In the last part of the game (2 frost cards out) it values cards in hand less and does not look ahead |

## Balance report

Run the report from the root of the repository:

```sh
npm run balance -- --games 500 --level normal
```

| Option | Values | Default |
| --- | --- | --- |
| `--games` | a whole number from 1 | 500 |
| `--level` | `easy`, `normal`, `hard`, for both seats | `normal` |

The seeds are `balance-0`, `balance-1` and so on, so the same options give the same
report. The report shows:

- the mean turns, trees and guests for the starting seat and the other seat;
- the scores at 10, 50 and 90 percent;
- how often the starting seat wins, and how often the game is a draw;
- for each species: the number at the end of each game, the mean points of one, and the
  share of winning forests that have it.

The code of the report is `scripts/balance.ts`. The figures come from
`measureBalance`.
