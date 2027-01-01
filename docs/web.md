# The web app

`apps/web` (`@fourfold/web`) is the game in the browser: one player against the bot,
made for a phone, and the table for a game between two people. It uses React and
Vite, and gets all rules and the bot from [the engine](engine.md). The home screen
and the game against the bot need no server and no account. Only
[sign-in](web/sign-in.md), the profile, [a game with someone](#an-online-game) and
[a search for an opponent](#find-an-opponent) call the server. Home asks for the open
games only on a device where a player signed in.

## Run it

Install first: see [README.md](../README.md#play).

```sh
npm run dev                           # with the server, for sign-in and profile
npm run dev -w apps/web               # this computer only
npm run dev -w apps/web -- --host     # also other devices in your network
```

Only `npm run dev` starts [the server](server.md). The two other commands give the
game against the bot.

`npm run build` writes the static files to `apps/web/dist`. `npm run preview -w
apps/web` serves them with the headers for all paths in `public/_headers`. Nothing
is deployed.

## Security headers and updates

`public/_headers` gives each file of the site a Content-Security-Policy of
`default-src 'self'`. The page can load only files of its own site. Thus there is
no inline script, no inline style element and no `data:` address. The build does
not inline assets. `zod` tries `eval` to check data faster, so `noEval.ts` turns that
off before a schema is built.

For a short time after a deploy, a server with the old version does not have the
files of the new one. `public/recover.js` loads the page again after 2, 4 and 8
seconds when the script or a style sheet does not load. Then it shows **Try
again**. It never reloads a page that runs.

`public/privacy.html` is the page at `/privacy`: what the site stores, for how long
and how to delete it. It is a static page without scripts, with its own style in
`public/privacy.css`, and it opens without an account. The sign-in screen and
Profile link to it. `npm test` fails when a migration makes a table that the test of
the page does not name. Change the page when the server or the browser starts to
keep something else.

`public/404.html` is the page for an address that does not exist. `npm run preview`
does not use it for such an address.

## The screens

The part of the address after `#` selects the screen.

| Screen | Address | Content |
| --- | --- | --- |
| Home | `#/` | first what waits for you: the [invites and rematch requests](#what-waits-for-you), your [Anytime search](#the-anytime-search) and the open [games that wait for you](#my-games). Then the level of the bot (Easy, Normal or Hard), **Play against the bot**, **Continue** when there is a saved game, **Play with someone** and **Find an opponent**, side by side. Then, after a sign-in, **My games** with how many games wait for you and [**Friends**](#friends) with how many friend requests wait, side by side. Then **How to play** and **Profile**, side by side. The picture of the tree gets smaller when something waits |
| Bot game | `#/bot` | the table. `#/game` without an id leads here |
| New game | `#/new` | the choice between Live and Anytime, then **Get a link**, which makes a game and leads to `#/game/<id>`, or a friend to invite. See [start a game](#start-a-game) |
| Invite | `#/game/<id>?invite=1` | what a shared link opens. See [the invite link](#the-invite-link) |
| Online game | `#/game/<id>` | the table of a game against a person. See [an online game](#an-online-game) |
| My games | `#/games` | the open and the finished games. See [my games](#my-games) |
| Live search | `#/search` | the search for an opponent for a live game. See [find an opponent](#find-an-opponent) |
| Friends | `#/friends` | the friend requests and the friends. See [friends](#friends) |
| Friend link | `#/friend/<code>` | what a friend link opens. See [friend links](#friend-links) |
| How to play | `#/rules` | the rules in short, and each tree and guest |
| Profile | `#/profile` | the name of the player, the switch [**Show friends when I am online**](server.md#who-is-online), [notifications](#notifications), [the numbers of the player](web/sign-in.md#the-profile), **Change name**, **Sign out**, **Delete account** and the offer to [install the app](#install-on-the-home-screen). See [sign-in](web/sign-in.md#the-profile) |
| Sign in | `#/signin` | see [sign-in](web/sign-in.md) |

**Play against the bot** replaces the saved game. When you open `#/bot` without a saved
game, a new game starts.

### The table

From top to bottom:

- One tab for you and one for the bot, with trees, cards and points. A tab shows
  the forest of that player. The house button goes home.
- The forest: a grid of trees with a small picture for each guest.
- A line that tells what the bot did, and what you got from an effect or a bonus.
- Your turn, the frost cards, the **Draw** button and the forest floor. A first
  hand without a tree also gets **Swap this hand**.
- Your hand.

The table marks what changed. The tree that the last played card changed or added
has an outline, on the tab of the player who played it. The cards that came into
your hand with your last action have the label **New**. When you draw two cards in
one turn, both have the label. The label goes away while you play a card, and with
your first action of your next turn.

These parts open on top of the table or in its middle:

- **Play panel**: tap a card in your hand. Pick a half, tap a tree for a guest, tap
  the cards that pay, then **Play**. **Face down** plays the card as a bare tree.
- **Floor card**: tap a card on the forest floor to read it and to take it.
- **Tree sheet**: tap a tree in the forest to read its texts and points. The arrows
  go to the other trees.
- **Result**: shows at the end of a game, with the winner or a draw, the points of
  both players and their parts, **Look at the forests** and **Home** side by side.
  Against the
  bot it also has **Play again** at the same level.

## An online game

`#/game/<id>` shows the game `<id>` of [the server](server.md). A signed-out player
signs in first and comes back.

The table is the same as against the bot, with the name of the other player. The
server decides each move: the table shows it when the new state arrives, and sends
no second move before that. When the server refuses a move, its reason takes the
line under the forest. A move that you make while the connection is lost is not
sent, and the same line says so.

When a player resigns or does not play in time, the result also says who did it,
for example "Ben resigned" or "You did not play in time". A reload after the end
shows the result again while the server keeps the game.

The table of an online game also shows:

- The time that is left of the turn. In a live game these are seconds; under 10
  seconds they stand out and are read out once. In an Anytime game these are whole
  days and hours, and under a day whole hours or minutes. The count starts when the state of the server arrives, so a wrong
  clock of the device has no effect.
- When the time is over: on your own turn, that you can still play. On the turn of
  the other player, **End the game**, which asks once.
- A banner when your connection is lost for 1 second. A live game also has one for
  the connection of the other player.
- The menu **⋯** in the place of the house button, with **Home** and **Resign**.
  **Resign** asks once. The menu also has the buttons for
  [the other player](#the-other-player).

The game against the bot shows none of these.

When an Anytime game opens, the line under the forest tells what the other player
did since your last turn, and the marks of [the table](#the-table) follow those
moves. A reload shows the same line. See
[`lastMoves`](server.md#reconnects).

Before the table, the screen says that it opens the game or waits for the other
player. The maker of the game sees [the link](#start-a-game) instead, or after an invite
[the friend](#invite-a-friend). When you
cannot join, it says why, and **Home** leads back: the game has two players, you
have too many open games, the game is no longer there, or the game is open in
another page.

### Rematch

The result of an online game has **Play again**, which asks the other player for a
[rematch](server.md#rematches). When both want it, the app opens the new game for both.
A line says what happens:

| State | Line | Buttons |
| --- | --- | --- |
| You asked | Waiting for Ben… | none |
| Ben asked | Ben wants to play again. | **Play again**, **No thanks** |
| Declined, or a player has too many open games | who declined or who has too many | **Play again** |
| The other account is deleted | Ben deleted the account. | none |
| The server is still making the game | Starting the new game… | none |
| No connection to the game | Not connected. A rematch is not possible now. | none |

### The other player

The result of an online game and its menu **⋯** have **Add friend** and **Block**, both
during and after the game. In the result, **Block** is a quiet text button. In the place of **Add friend** the app says **Request sent**
or **Friends** when that is so. **Block** asks once and says what it does. After a
block, the app says that the player is blocked and the result offers no rematch.
Profile lists the [blocked players](server.md#blocks), each with **Unblock**.

The server does not say whether the player of a game is blocked. The app keeps this in
the tab, so another tab or device shows the buttons again.

### What waits for you

Home and My games show the [invites](server.md#invites) of friends and the rematch
requests together, the newest first. Each has Live or Anytime, the time left, **Play**
and **No thanks**. **Play** on an invite opens the game. **Play** on a rematch request
opens the new game, and when no game can start, a line says why. A request whose time
is over goes away. The app counts the time left from the time of the server, so a
wrong clock of the device has no effect.

### Start a game

**Play with someone** on Home opens `#/new`. A signed-out player signs in first. Then
the player chooses the kind of game and presses **Get a link**:

| Choice | Line | `pace` of [the server](server.md) |
| --- | --- | --- |
| Live | You are both here. 60 seconds per turn. | `live` |
| Anytime | Play when it suits you. Up to 3 days per turn. | `relaxed` |

The device remembers the choice. The first time it is Live. The app then shows the link
of the game, `/#/game/<id>?invite=1`. The link of an Anytime game ends in
`&pace=relaxed`.

- **Share the link** opens the share sheet of the phone. Where there is none, or it
  does not open, the button copies the link and the screen says so.
- **Cancel game** asks once, then ends the game. The link stops working.

The link of a live game works for 10 minutes and that of an Anytime game for 7 days,
and the screen shows the time that is left. The screen of an Anytime game also says
that you can leave. When the
server gives no answer to the request for a game, the app does not ask again: My
games lists the game if it was made.

Home lists only the open games that wait for you: it is your turn, or the time of the
other player is over. Tap a game to open it. The
other open games are in [My games](#my-games) only. When the list cannot load, Home
says so.

### Find an opponent

**Find an opponent** on Home asks for Live or Anytime, then **Search**. A signed-out
player signs in first. The device remembers the choice, which is the same as for
[start a game](#start-a-game). Anytime starts a
[search for an opponent](server.md#search-for-an-opponent). It also offers
[notifications](#notifications), one time on each device, when they are not on
already. When somebody waits, the game opens at once. Else
[the Anytime search](#the-anytime-search) waits. When the search fails, the dialog
says why.

Live opens `#/search`, which runs a [live search](server.md#live-search). It shows the
time waited and **Stop**. When a match comes, the page takes its seat, and it opens the
game when the cards are dealt. When the other player does not join, the search goes on.

After 60 seconds without a match, the page also offers **Play against the bot** and
**Keep looking**. The search continues behind this choice, so a match still opens the
game. **Keep looking** hides the choice. **Play against the bot** stops the search and
continues the saved bot game, or starts one when there is none or it is over.

When you leave the page, the search stops. When the server ends the search, the page
says why, with **Search again** and **Home**. At the limit of open games there is only
**Home**.

### The Anytime search

Home and My games show what became of an Anytime search:

| State | The screen shows | Buttons |
| --- | --- | --- |
| The search waits | **Looking for an opponent** and the time left | **Stop** |
| It gave a game that this device did not open yet | **Your game against Ben has started** | **Play** |
| It ended without a game | **Nobody wanted to play this week. Search again?** | **Search again**, **No thanks** |

The server reports only a waiting search. A device knows the last two states because
it kept the search that it showed. Thus another device does not show them.

### Invite a friend

A player who has friends can invite one instead of sharing a link, in two places:

- **Play with someone** lists the friends below **Get a link**. A tap on a name
  invites that friend to a game of the chosen kind.
- **Play** next to a friend on [Friends](#friends) shows Live and Anytime. A tap on one
  sends the invite.

The waiting screen names the friend and shows the time that is left of the
[invite](server.md#invites). **Cancel invite** takes it back. When the friend
declines, the screen says that the friend cannot play now. When the time is over, it
says that the friend did not answer. When the invite ends before that time for another
reason, it says that the invite is over. Each has a button that invites the friend again.

When the two have an open invite already, the app opens that game and makes no second
one. When the friend sent that invite, a line asks you to answer it first.

The name of the friend is in this browser only. On another device, the waiting screen
of the game shows the link, which only the invited friend can use.

### My games

`#/games` shows the games of the signed-in player. A signed-out player signs in first
and comes back. Above the lists it shows [the Anytime search](#the-anytime-search) and
[what waits for you](#what-waits-for-you).

- **Open** has the games that wait for you first: it is your turn, or the time of the
  other player is over. In each part the game with the least time left comes first. A
  row has the other player, Live or Anytime and the time left. When the time of the
  other player is over, the row says **Time is over** in the place of the turn, and you
  can [end the game](server.md#the-clock). Nothing ends by itself. Tap a row to open
  the game.
- A game that waits for its link also has **Share the link** and **Cancel game**, which
  asks once. A game with an invite names the friend and has only **Cancel invite**.
- **Finished** has the last [finished games](server.md#finished-games): the result,
  both scores with your score first, and Live or Anytime. After a resignation or a
  timeout, the row also says who did it.

The list loads again when the page comes back and once a minute while the page is
visible. Home does the same. When a load fails, the screen says so and
has **Try again**.

### Friends

`#/friends` shows the [friends](server.md#friends) of the signed-in player. A
signed-out player signs in first and comes back. It also has the setting for
[notifications](#notifications).

- **Add a friend** makes a [friend link](#friend-links) and shares it. **Your
  links** lists the links that work.
- **Requests** shows when a request waits, each with **Accept** and **No thanks**.
- **Your friends** has each friend with a mark and **Online**, **In a game** or
  **Away**, the friends who are [online](server.md#who-is-online) first. Each friend
  has **Play**, which [invites](#invite-a-friend) the friend, and **End friendship**,
  which asks once.

When an answer does not work, a line says why. The list loads again when the page
comes back and every 30 seconds while the page is visible. When a load fails, the screen says so and has **Try again**. On a device
where a player signed in, Home has **Friends**, with how many requests wait.

### Friend links

**Add a friend** makes a new [friend link](server.md#friend-links),
`/#/friend/<code>`, and opens the share sheet of the phone, or copies the link. The
server keeps only a hash of the code, so the device that made the link keeps the code.

Each row of **Your links** has the name of the link (or its date), the time left and
how many friends joined. **⋯** gives **Share** (or **Copy**), **Rename**, **7 more
days** and **Stop**, which asks once. With two or more links there is **Stop all
links**, which also asks once. When the list does not load, the screen says so and has
**Try again**. A link that this device did not make has no **Share**, and the row says so.

The app takes the code out of the address at once, goes to `#/friend` and keeps the
code in the tab, also through the sign-in. So no address of the server has the code. A
signed-out player signs in first and comes back. The screen asks **Accept** or **No
thanks**. **Accept** leads to Friends. When there is nothing to accept, a line says why:
the link is over, it is your own, you are friends already, a player has 100 friends, or
you tried too many links that did not work.

When the share sheet does not open and the link cannot be copied, the app shows the
link with a button **Share** or **Copy**.

### The invite link

The link shows that it is a game of Fourfold and whether it is Live or Anytime, with
**Play** and **No thanks**.
**Play** opens the game, and a signed-out player signs in first. **No thanks** leads
Home and takes no seat. A player who has a seat in the game, and the device that made
it, go straight to the game.

## The parts

All folders are in `apps/web/src`.

| Path | Content |
| --- | --- |
| `main.tsx`, `App.tsx` | the start and the choice of the screen |
| `screens/` | the home, my games, friends, friend link, table, new game, live search, waiting, invite, online game, result, rules, sign-in and profile screens, the requests that wait for you, the list of blocked players, the switch for who is online, the setting and the offer of notifications, and the sheets for the name, to block and to delete the account |
| `table/` | the parts of the table, `usePlay`, which holds the card that you are about to play, and `TableGame`, the game that the table shows, against the bot or a person |
| `forest/` | the grid of trees and the tree sheet |
| `cards/` | the cards and the texts of the species |
| `game/` | the game against the bot (`useBotGame`), the online game (`useOnlineGame`), the saved game and the seed |
| `botLevel.ts` | the level of the bot |
| `noEval.ts` | turns `eval` off in `zod` |
| `data/` | the calls to the server, the signed-in player, the games, friends, friend links, blocks, statistics and rematches of the player, the invites and the sign of life, the choice between Live and Anytime, the notifications of this browser (`push.ts`), the Anytime search (`search.ts`), the share of a link, the sign-in address, the connection to an online game (`gameConnection.ts`, `liveSocket.ts`) and the live search (`liveSearch.ts`) |
| `ui/`, `styles/` | the shared frame, styles of buttons and sheets, and colors |
| `art/` | the pictures |
| `pwa/` | the offer to install (`install.ts`, `InstallOffer.tsx`) and the tests of the manifest, `public/sw.js` and `public/recover.js` |

## Sign of life

While the page is visible and a player is signed in here, the app asks for
`/api/me/games` with the header `X-Fourfold-Visible`: when the app opens, when the
player signs in, when the page comes back and once a minute. On Home and My games
the loads of the games are that sign. A hidden page sends none. See
[who is online](server.md#who-is-online).

## Install on the home screen

`public/manifest.webmanifest` lets a browser open the site as an app, without the
bars of the browser. `public/icon.png` (for the tab) and the icons in `public/icons`
show the hornbeam of `src/art/t-hornbeam.webp` on a dark green ground. The maskable
icon and the icon for an iPhone fill the whole square. To make them again:
`uv run --with pillow==13.0.0 python docs/design/art/icons.py`.

Profile shows the offer that fits the browser:

| Browser | Profile shows |
| --- | --- |
| Gives an install offer, for example Chrome or Edge | **Install the app**, which opens the dialog of the browser |
| A browser on an iPhone | the steps through **Share** and **Add to Home Screen** |
| The installed app, or any other browser | nothing |

The browser inside another app on an iPhone shows no steps and offers no
notifications. Open the site in Safari for them.

A production build registers `public/sw.js`. It has no `fetch` handler and no
cache, so each page and each call goes to the network and a new version shows at
once. It also shows the [notifications](#notifications).

## Notifications

A signed-in player turns notifications on and off on Friends or Profile, for this
browser only. The browser asks for permission only after a tap on **Turn on
notifications**.

| State | The screen shows |
| --- | --- |
| Off | **Turn on notifications** |
| On | **Turn off notifications** and the switch **Your turn** |
| The browser blocks them | how to allow them in the settings |
| An iPhone browser without push support | that you must install Fourfold first |
| The server has no [keys](server.md#notifications), or there is no service worker | nothing |

The service worker is only in a production build, so `npm run dev` shows nothing.

With **Your turn** off, this device gets no turns and no reminders, but still
the other [messages](server.md#what-a-player-is-told). The result of an Anytime
game and an Anytime [search](#find-an-opponent) offer notifications one time on each
device, when they are not on already. **Not now** closes the offer.

Each message has the title Fourfold. It is silent from 22:00 to 8:00 on the
device. A tap opens the game for a turn, a reminder or a found opponent, My games
for an invite or a rematch request, and Friends for the other messages. An open page
of the app takes the tap; else a new window opens. An online game that is visible
closes its notifications.

When the app loads the signed-in player, it stores the device on the server again,
so the device belongs to the current session. It does not do that for a
subscription that was made for an older server key. A sign-out, a deleted account
and a sign-in of another player end the subscription in the browser. A session that
ran out removes the device from the server only: the browser keeps the
subscription until the next sign-in.

## Lost connections

`data/gameConnection.ts` holds the game that the server sends over the
[messages of the server](server.md#messages). It sends `join` on each new socket,
and `visibility` when the page is hidden or visible. `data/liveSocket.ts` holds one
WebSocket to `/api/games/<id>`. A connection
can die without a `close`, so the page asks the server with the text `ping`.

| When | What the page does |
| --- | --- |
| 10 seconds without a message | sends `ping` |
| a move without an answer for 3 seconds | sends `ping` |
| the page becomes visible, `pageshow` or `online` | sends `ping`, or connects at once when there is no socket |
| no message for 5 seconds after a `ping` | lets the socket go |
| a new socket is not joined after 8 seconds | lets the socket go |
| the browser says `offline` | lets the socket go |

After a loss it connects again after 0.5, 1, 2 and 4 seconds, then every 5 seconds
in the first minute and every 15 seconds after that. A hidden page sends no `ping`
and tries at most once a minute. The page stops only when another page took over the
seat (close code 4000), or after `room-full`, `too-many-games`, `expired`,
`account-deleted`, `invite-declined` or `invite-expired`. A
finished game stays `over` after such an error, so the result stays on the screen.

The [live search](#find-an-opponent) uses the same socket and times. It keeps the
time waited while it connects again.

The page never sends a move again by itself. `send` gives false while there is no
connection, and for a move while the server has not answered the last one.

## Where a game is saved

The game is in the local storage of the browser:

| Key | Content |
| --- | --- |
| `fourfold.game` | the level of the bot and the full state of one game |
| `fourfold.level` | the level that you chose last |
| `fourfold.pace` | the kind of game that you chose last, `live` or `relaxed` |
| `fourfold.signedIn` | present while a player is signed in here |
| `fourfold.made` | the ids of the last 20 games that this device made, until sign-out or account deletion |
| `fourfold.friendLinks.<player id>` | the codes of the friend links that this device made, until the list loads without the link, or account deletion |
| `fourfold.push` | the id of the player who turned [notifications](#notifications) on here, until they are turned off, sign-out, account deletion or a sign-in of another player. A session that ran out leaves it |
| `fourfold.push.noturns.<player id>` | present while that player has **Your turn** off |
| `fourfold.push.offered` | present after the app offered notifications |
| `fourfold.search` | the [Anytime search](#the-anytime-search) that this device showed: when it was asked and ends, and the ids of the games that the player had then. It goes when the app has nothing more to tell about it, and at sign-out or account deletion |
| `fourfold.opened` | the ids of the last 50 online games that this device opened, until sign-out or account deletion |
| `fourfold.invites` | the last 10 invites that this device sent, each with the game, the friend, the kind and its end. One goes when you open its started game, cancel it or invite again, or when it is over and you send a new one, all at sign-out or account deletion |

The code of an opened friend link is in `sessionStorage` under `fourfold.friendLink`,
until you answer it or close the tab. `fourfold.blocked` there has the ids of the games
whose other player you blocked, until you unblock a player, sign out or close the tab.

The app saves after each action, so you can close the page and continue later. A
finished game stays saved until you start a new one.

The storage belongs to one browser and one address. A phone and a computer do not
share a game. `localhost` and the network address of the same computer do not
share one either.

The app ignores a saved game that it cannot read, or that has another version
(`version` in `game/savedGame.ts`). When the browser refuses the storage, you can
play, but the game is not saved.

## Tests

- `npm test` runs the unit and screen tests, `apps/web/src/**/*.test.{ts,tsx}`, in
  jsdom.
- `npm run e2e` runs `apps/web/e2e` in Chromium, against the web app and the
  server that it starts. It builds the app first:
  - a full game on each level of the bot (Easy at 320 px wide, the others at
    360 px) and a check for accessibility. These tests block `/api`.
  - one game on the built site with its headers, which fails on a console error.
  - a check that the table of an online game fits at 320 x 568 px, with a server
    that the test fakes.
  - a full online game between two browsers at 360 x 640 px, from the link to the
    result. It reloads one page and cuts one connection, and checks after each
    move that both pages show the same scores.
  - a check that two browsers that search for a live game get the same game.

  `e2e/table.ts` holds the steps that play a card. See
  [README.md](../README.md#browser-test) to install the browser.

CI runs both.
