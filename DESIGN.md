# Fourfold: design

Each topic is **Decided** (by the owner), **Proposed** or **Open**. Build only on
Decided and Proposed topics, and keep a Proposed one easy to change.

## 1. Product

- **Decided** (owner, 2026-12-29): a project of its own, with its own public
  repository and its own factory. It is not a mode of Milestones.
- **Decided**: original work only. Mechanics are free to use. Names, theme, art,
  card list and all texts are our own.
- **Decided** (owner, 2026-12-31): the name is "Fourfold".
- **Decided** (owner, 2026-12-29): the theme is a forest, with forest flora and
  fauna. Trees are the base cards. Animals, plants and fungi are the guests.
  Real species are fine; the selection, drawings, texts and values are our own.
- **Decided** (owner, 2026-12-31): a web app for phone and computer, online, each
  player on their own device.

## 2. The game in short

**Decided** (owner, 2026-12-29): this flow. The exact rules, numbers and cards are in
[docs/rules.md](docs/rules.md). The owner approved them as the start.

- Each player builds a row of **base cards**. Every base has four sides: above,
  below, left and right. A side takes one **guest card**, unless a card says
  otherwise.
- A guest card shows two guests, one on each half. You play one half; the other
  half is covered.
- On your turn you either draw two cards, from the pile or from the shared open
  area, or play one card.
- A card costs a number of other cards from your hand. They go to the open area,
  where everybody can take them. Paying with matching cards gives a bonus.
- The open area is cleared when it gets too full. The hand has a maximum.
- Cards can give something at once, work for the rest of the game, or give points
  at the end. Points mostly depend on what else is in your own row, sometimes on
  who has the most of something.
- The game ends when the last of a few end cards comes out of the lower part of
  the pile.
- Players take strict turns. Nobody has to act in the turn of somebody else, so
  the game suits both live play and one turn at a time over days.

## 3. First version

- **Decided** (owner, 2026-12-29): first one player against the bot, on one device and
  without an account. Playing online with 2 comes directly after that.
- **Decided** (owner, 2026-12-29): a deck of our own with 22 species, instead of a full set.
- **Proposed**: later: up to 5 players, more species.

## 4. The table on a phone

The largest risk of this project, so it comes first.

- **Decided** (owner, 2026-12-29): before any rules are built, a clickable design shows a full game
  on a phone of 360 px: your own row of 10 or more bases with guests on all
  sides, the row of the other player, the open area, your hand, and paying for a
  card.
- **Decided** (owner, 2026-12-29): the design is pleasant enough on a phone, so the
  project goes on.
- **Proposed**: the first design is `docs/design/phone-table.html`. Open it in a
  browser. The row is a grid of 4 trees wide, each guest is a small picture on its
  side of the tree, and a tap on a tree shows the full texts. Its species, numbers,
  texts and points are placeholders, not decisions.
- **Decided** (owner, 2026-12-29): the look is realistic, not childish: lifelike
  trees and animals. The owner finds the rest of the first design good enough for
  a first version.
- **Proposed**: the pictures are our own, made with an image model on the computer
  of the owner. `docs/design/art/generate.py` holds the descriptions. The current
  ones are test pictures made with Z-Image-Turbo (Apache 2.0). A person has to
  check each species before a picture is final.

## 5. Technique

- **Decided** (owner, 2026-12-29): the rules, the table and the bot come first, in the
  shape that the server of Milestones expects from a game (`apps/server/src/play.ts`
  there). Then the online parts of Milestones are copied: accounts, friends, invites,
  the game room, reconnecting and notifications. Copied, not shared: a change for one
  game cannot break the other, and a fix has to be made in both.
- **Decided** (owner, 2026-12-31): online play works the way Milestones does it. That
  gives: sign in with Google, a game by link, live and Anytime games, the list of
  games, rematches, statistics, friends, invites, friend links, blocks, who is online,
  notifications, and finding an opponent. When a detail is not written here or in a
  work item, the behavior of Milestones is the answer.
- **Decided** (owner, 2026-12-31): hosting is Cloudflare, in the account that Milestones
  uses, on the free plan. Fourfold has its own Worker and database there. Both games
  share the daily limits of the account.
- **Proposed**: differences with Milestones. No groups: the rules are for two players.
  No quick reactions and sounds in the first online version. The bot stays on the
  device and needs no account, so a live search that finds nobody within 60 seconds
  asks if the player wants to play the bot, instead of starting that game by itself.
