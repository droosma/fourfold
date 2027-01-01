# The server

`apps/server` (`@fourfold/server`) is a Cloudflare Worker with a D1 database. It
keeps the accounts of the players and runs the [online games](#online-games). The
game against the bot does not use it. The
shapes that the server and the app share are in `packages/protocol`
(`@fourfold/protocol`). Nothing is deployed.

## Run it

Install first: see [README.md](../README.md#play). Then, in the root of the
repository:

```sh
npm run dev
```

This starts the server and [the web app](web.md). The app sends `/api` to the
server, so both use one address: `http://localhost:5173`. The server itself
listens on port 8787. `WEB_PORT` and `SERVER_PORT` change the ports. Press Ctrl+C
to stop both.

It needs no Cloudflare account and no secret. Before the server starts, it applies
the migrations to the local database.

```sh
curl http://localhost:5173/api/health
```

`npm run dev -w apps/server` starts the server alone.

## Routes

| Route | Answer |
| --- | --- |
| `GET /api/health` | 200 `{ ok: true, version }`, or 503 `{ ok: false, failed: 'database' }` when the database does not answer or lacks the newest migration |
| `GET /api/auth/config` | 200 `{ dev, google }`: `dev` is true when [the dev player](#dev-player) is allowed, `google` when both Google keys are set |
| `GET /api/push` | 200 `{ publicKey }`: the public key for [notifications](#notifications), or `null` |
| `PUT /api/me/push` with `{ endpoint, keys: { p256dh, auth }, turns }` | 204: stores the [device](#notifications), 400 for a bad body or an address that is not of a push service, 409 `{ error: 'no-notifications' }` without the keys |
| `DELETE /api/me/push` with `{ endpoint }` | 204: removes the [device](#notifications) of the player, or 400 |
| `GET /api/auth/google/start?returnTo=` | 302 to Google, or to `#/signin?error=1` without the Google keys |
| `GET /api/auth/google/callback` | 302 to `returnTo` with a session, or to `#/signin?error=1` without one |
| `POST /api/auth/signout` | 204: ends the session and removes the [devices](#notifications) that it turned on |
| `GET /api/me` | 200 `{ id, name, nameChosen, createdAt, showOnline }` |
| `PATCH /api/me` with `{ name }` or `{ showOnline }` | 200 with the new account, or 400 for a bad body. `showOnline` sets [who sees that you are online](#who-is-online) |
| `DELETE /api/me` | 204: removes the player, the identities and the sessions, removes the [friendships and requests](#friends), the [search](#search-for-an-opponent), the [blocks](#blocks) and the [rematch](#rematches) requests and the [invites](#invites) of the player, removes the [friend links](#friend-links), removes the [devices](#notifications), takes the player out of the [finished games](#finished-games), or 409 `{ error: 'open-games' }` while the player has an [open game](#open-games) |
| `GET /api/me/games` | 200 `{ now, open, finished, rematches, invites, searches }`, where `now` is the time of the server: the [open games](#open-games), the last [finished games](#finished-games), the [rematch](#rematches) requests, the [invites](#invites) and the waiting [search](#search-for-an-opponent), with `Cache-Control: no-store`. With the header `X-Fourfold-Visible` it is a [sign of life](#who-is-online) |
| `GET /api/me/stats` | 200: the [statistics](#statistics) of the player, with `Cache-Control: no-store` |
| `GET /api/me/friends` | 200 `{ friends, requests }`: the [friends](#friends) and the requests that wait for you, with `Cache-Control: no-store` |
| `POST /api/me/friends/:id` | 204: accepts a [friend](#friends) request, 404 without one, 409 `{ error, player }` at a limit |
| `DELETE /api/me/friends/:id` | 204: declines a request or ends a friendship, or 404 without either |
| `GET /api/me/friend-links` | 200 `{ links }`: your working [friend links](#friend-links), with `Cache-Control: no-store` |
| `POST /api/me/friend-links` | 200 `{ id, code, endsAt }`: a new [friend link](#friend-links), or 409 `{ error: 'too-many-links' }` |
| `DELETE /api/me/friend-links` | 204: stops all your friend links |
| `POST /api/me/friend-links/own` with `{ code }` | 200 `{ id }` of your working link with that code, 400 or 404 |
| `PATCH /api/me/friend-links/:id` with `{ name }` | 204: names the link, 400 or 404 |
| `POST /api/me/friend-links/:id/extend` | 204: the link works 7 days from now, or 404 |
| `DELETE /api/me/friend-links/:id` | 204: stops the link, or 404 |
| `POST /api/friend-link/open` with `{ code }` | 200 `{ state }`: what the [friend link](#friend-links) means to you, 400, 404 or 429 `{ error: 'too-many-tries' }` |
| `POST /api/friend-link/accept` with `{ code }` | 204: you are friends, 400, 404, 429, or 409 `{ error }`: `own-link` or `already-friends`, or `{ error, player }` at a limit |
| `POST /api/me/blocks` with `{ gameId }` | 204: [blocks](#blocks) the other player of the game, 400 for a bad body, 404 when you have no seat in a dealt game, 409 `{ error }`: `player-gone` or `too-many-blocks` |
| `DELETE /api/me/blocks` with `{ gameId }` | 204: takes back the [block](#blocks) of the other player of the game, or 400, 404 or 409 as for `POST` |
| `GET /api/me/blocks` | 200 `{ blocks }`: the [blocks](#blocks) of the player, with `Cache-Control: no-store` |
| `DELETE /api/me/blocks/:id` | 204: takes back the [block](#blocks) with that id, or 404 |
| `POST /api/search` | 201 `{ state: 'matched', gameId }` or 202 `{ state: 'waiting', endsAt }` of a [search for an opponent](#search-for-an-opponent), 409 `{ error: 'too-many-games' }` at the limit, 503 `{ error: 'unavailable' }` when the database fails |
| `DELETE /api/search` | 204: stops the waiting [search](#search-for-an-opponent), or 404 without one, also when it already found a game |
| `GET /api/search/live` as a WebSocket | 101: a [live search](#live-search), 401 without a signed-in player, 403 from another origin |
| `GET /api/games/:id/friend` | 200 `{ friend }`: `friend`, `asked` or `none` for the other player of the game, or 404 |
| `POST /api/games/:id/friend` | 200 `{ friend }`: `asked` or `friend`, 404 when you have no seat in a dealt game, 409 `{ error }`: `player-gone` or `blocked`, or 409 `{ error, player }` at a limit |
| `POST /api/games` with `{ pace?, friendshipId? }` | 201 `{ gameId }`, 400 for a bad body, 404 `{ error: 'not-a-friend' }`, 409 `{ error: 'too-many-games' }` at the limit, 409 `{ error: 'already-invited', gameId }` while the two have an [invite](#invites), 503 `{ error: 'unavailable' }` when the database fails, 500 when the room cannot be made |
| `POST /api/games/:id/rematch` | 200 `{ gameId }` of the [rematch](#rematches), 404 without a request to accept, 409 `{ error, player }` when a player cannot start, 503 `{ error: 'unavailable' }` when the database or the new room fails |
| `DELETE /api/games/:id/rematch` | 204: declines a [rematch](#rematches) request, or 404 without one |
| `POST /api/games/:id/invite` | 200 `{ gameId }`: accepts an Anytime [invite](#invites), 404 without one, 409 `{ error: 'too-many-games' }` at the limit, 503 `{ error: 'unavailable' }` when the database fails |
| `DELETE /api/games/:id/invite` | 204: ends a game that waits for its second player, or declines an [invite](#invites), 404 when the player has no seat in such a game and no invite to it, 409 when the second seat is taken |
| `GET /api/games/:id` as a WebSocket | 101: the connection to an [online game](#online-games), or 404 for a text that is not a game id |

The sign-out route, the `/api/me`, `/api/friend-link`, `/api/search` and `/api/games` routes answer 401
without a signed-in player. A request that changes something, and the WebSocket,
need the `Origin` header of the app, else the answer is 403. The app is at
`APP_ORIGIN`, or else at the origin of the request.
`npm run dev` sets `APP_ORIGIN` to `http://localhost:<WEB_PORT>`.

A name is 1 to 20 characters after trimming.

## Online games

Each game has its own room, the Durable Object `GameRoom`. The server decides each
move with [the engine](engine.md). The maker gets the first seat from
`POST /api/games`. Both players then connect to `GET /api/games/:id` and send
`join`. The first other player who joins gets the second seat, except in a game
with an [invite](#invites). A coin toss picks who starts.

A game has a pace, which the maker gives as `pace` in `POST /api/games`:

| Pace | The cards are dealt | Use |
| --- | --- | --- |
| `live` (the default) | when both are connected | both play at the same time |
| `relaxed` | when the second player joins, also when the maker is away | each plays when they have time |

On screen, `relaxed` is **Anytime**. The player chooses when they
[start a game](web.md#start-a-game).

## Messages

Each message is one JSON object in a text frame, with a `type`. The shapes are in
`packages/protocol/src/client.ts` and `server.ts`.

The player sends:

| Message | Meaning |
| --- | --- |
| `{ type: 'join' }` | takes a seat, or comes back to it. This is the first message |
| `{ type: 'act', action }` | a move: an [action of the engine](engine.md#actions) |
| `{ type: 'resign' }` | gives up. The other player wins |
| `{ type: 'claimTimeout' }` | ends the game when the [time](#the-clock) of the other player is over |
| `{ type: 'rematch' }` | asks for or agrees to a [rematch](#rematches) after the end |
| `{ type: 'visibility', hidden }` | says that the page is hidden or visible. A player with a hidden page gets [notifications](#what-a-player-is-told) of the game |

The server sends:

| Message | Content |
| --- | --- |
| `joined` | `seat` (0 or 1), `gameId`, `pace` and `opponentName`, or `null` while the second seat is free. Then also `linkMsLeft`, the time left of the invite link |
| `events` | `events`: what the last move did, as [`eventsFor`](engine.md#events) gives it to this seat |
| `state` | `view` of this seat, `seats` (`name` and `connected` of each), `deadline` and `msLeft`. After a `join`, also [`lastMoves`](#reconnects) |
| `gameOver` | `result`, `startedAt`, `endedAt`, [`rematchVotes`, `rematchGameId` and `rematchRefused`](#rematches) |
| `error` | `code` and `message` |

After a move, each player gets `events` and then `state`, and at the end also
`gameOver`. A player gets `state` again when the other player comes or goes. The
seed and the cards that a player may not see are never sent. The times are in epoch
milliseconds.

An error goes to the sender only, and the game does not change. `code` is one of the
[errors of the engine](engine.md#errors), or:

| Code | Cause |
| --- | --- |
| `bad-message` | a message that the server does not know, or a second `join` |
| `not-joined` | a message before `join` |
| `not-started` | a move before the deal |
| `claim-own-turn` | `claimTimeout` on your own turn |
| `claim-too-early` | `claimTimeout` before the time is over |
| `room-full` | a third player, or somebody who is not the invited friend. The socket closes |
| `too-many-games` | a join at the [limit of open games](#open-games). The socket closes |
| `expired` | the room is gone. The socket closes |
| `invite-declined` | the invited friend declined, deleted the account or blocked you. The socket closes |
| `invite-expired` | the time of the [invite](#invites) is over. The socket closes |
| `account-deleted` | a join of an account that is deleted. The socket closes |
| `unavailable` | the database fails at a join. The socket closes, and the player can try again |

## The clock

A turn has 60 seconds in a `live` game and 3 days in a `relaxed` game. A new turn,
also an extra turn, gives the full time again. A
move that does not end the turn, as the first of two draws, keeps the deadline,
but leaves at least 10 seconds. A move after the deadline is allowed and gives the
full time again.

When the time is over, nothing happens by itself. The other player can send
`claimTimeout` and then wins with the reason `timeout`.

`msLeft` is the time that was left when the server sent the `state`. A client can
count it down without a correct clock of its own.

## Reconnects

A lost connection never ends a game. A player who connects again and sends `join`
gets the same seat, `joined`, and the running game as `state`, with `gameOver`
after the end. The missed `events` are not sent again.

In a `relaxed` game, that first `state` also has `lastMoves`: the events of the
moves of the other player since the end of your last turn, as
[`eventsFor`](engine.md#events) gives them to this seat. Two turns in a row are
both in it. The field is absent when the other player did nothing since then.

A player has one connection to a game. A newer one takes over, and the server closes
the older one with the code 4000.

The server answers the text `ping` with `pong`, also while the room sleeps.

When a new version of the server closes a connection to a `live` game, the current
turn gets 60 new seconds.

## The life of a room

| Game | The room ends |
| --- | --- |
| not dealt, `live` | 10 minutes after the game was made, or after the second player got the seat |
| not dealt, `relaxed` | 7 days after the game was made |
| running, `live` | 24 hours after the last move, without a result |
| running, `relaxed` | 14 days after the last move, without a result |
| finished | 24 hours after the end, and never before the game is [saved](#finished-games) |

A finished room stays longer than 24 hours while a [rematch](#rematches) request
waits.

`DELETE /api/games/:id/invite` ends a room that waits for its second player.

## Invites

A player invites a [friend](#friends) with `friendshipId` in `POST /api/games`.
The second seat is kept for that friend, also from somebody who has the address of
the game. Two players have at most one invite, whoever asked.

`invites` in `GET /api/me/games` shows the invite to the friend: `gameId`, `pace`,
`opponent`, `askedAt` and `endsAt`, newest first. An invite waits 10 minutes in a `live` game
and 7 days in a `relaxed` game. An invite to a game in which the friend already
has a seat is not listed. A game that waits for its invited friend has `invited`,
the name of that friend, in `open` of the player who asked.

The friend takes the seat with `join`. An Anytime invite can also be accepted with
`POST /api/games/:id/invite`, which deals the cards with nobody connected.

The game ends without a result when the friend declines, the player who asked
takes the invite back, the time is over, the friend deletes the account or one of
the two [blocks](#blocks) the other. A waiting player gets the error
`invite-declined`, `invite-expired` or, after a take back, `expired`.

## Open games

A player has at most 5 open games. A waiting [search](#search-for-an-opponent)
counts as one of them. A game is open for its maker from the start,
and for the other player from the join. A [rematch](#rematches) is open for both
from the start. It is not open after its end or after its
room expires. A join of a sixth game gets the error `too-many-games`.

Each item of `open` has these fields, newest first:

| Field | Content |
| --- | --- |
| `gameId` | the id of the game |
| `pace` | `live` or `relaxed` |
| `openedAt` | when the player got the seat, in epoch milliseconds |
| `opponent` | the name of the other player, or `null` |
| `yourTurn` | true when it is the turn of the player |
| `endsAt` | when the time of the turn is over. Before the deal it is `null`, or the end of the link of a `relaxed` game |
| `waits` | `link` while nobody else has a seat, else absent |

The room writes these rows when the turn or its end changes. Another move writes
them only after one hour. When the database fails, the game goes on and the room
tries again later. This also applies to a room that expires: it seats nobody and
keeps only what it needs to remove its rows. It stops after 35 tries. A row
without a move for 25 hours does not count, or for 14 days and one hour in a
`relaxed` game.

## Finished games

The room writes each game with a result to the database when the game ends. A
game that ends without a result is not saved. When the database fails, the room
tries again after 5 seconds, then 10, then twice as long each time, up to one
hour. It keeps trying until the game is saved. A second save changes nothing.

The summary of a seat has these numbers:

| Field | Content |
| --- | --- |
| `score` | the score in the result |
| `trees` | the trees in the row |
| `guests` | the guests on those trees |
| `turns` | the turns that the player ended, and the turn that completed the game. A game that was dealt before the server counted turns has only those since then |
| `timeouts` | 1 when the player lost because the time was over, else 0 |

When a player deletes the account, the saved games stay, without the player.

`finished` in `GET /api/me/games` has the last 50 saved games of the player,
newest first:

| Field | Content |
| --- | --- |
| `gameId` | the id of the game |
| `endedAt` | when the game ended, in epoch milliseconds |
| `pace` | `live` or `relaxed` |
| `opponent` | the name of the other player, or `null` when the account is deleted |
| `outcome` | `won`, `lost` or `draw` |
| `reason` | `completed`, `resign` or `timeout` |
| `scores` | two scores, the score of the player first |

## Rematches

After a game with a result, a player sends `rematch`. The other player agrees with
`rematch` or `POST /api/games/:id/rematch`, or declines with
`DELETE /api/games/:id/rematch`. Two votes make exactly one new game with the same
pace and the same players. The player who did not start the last game starts. A
`relaxed` rematch is dealt at once. A `live` rematch is dealt when both are
connected. When the room of the new game is gone, the players can ask again.

A request waits 10 minutes in a `live` game and 7 days in a `relaxed` game.
`rematches` in `GET /api/me/games` shows it to the player who is asked:
`gameId` of the finished game, `pace`, `opponent`, `askedAt` and `endsAt`.

`gameOver` has `rematchVotes` by seat and `rematchGameId`, which is `null` until
the new game exists. A player gets `gameOver` again when these change. After a
refusal it also has `rematchRefused` with a `seat` and a `reason`:

| Reason | `seat` |
| --- | --- |
| `declined` | declined the request |
| `too-many-games` | is at the [limit of open games](#open-games) |
| `player-gone` | has deleted the account |

When the database or the new room fails after two votes, the votes stay and the
room tries again after 5 seconds while a player is connected. When nobody is
connected then, it tries again when a player joins the finished game.

## Friends

A player asks the other player of a game to be friends, from the deal on and also
after the end. Two players are friends when one asks and the other accepts, or
when both ask. A player who declines is not reported: for the player who asked,
the request still reads as `asked` and cannot be sent again. The player who
declined can ask, which makes both friends at once. Either friend can end a
friendship, and then each can ask again.

A player has at most 100 friends, 100 open requests sent and 100 requests that
wait. The 409 has `error` (`too-many-friends` or `too-many-requests`) and
`player` (`you` or `opponent`), who is at the limit.

Each item of `friends` and `requests` has an `id` and a `name`. The id is that of
the friendship: no reply has the id of a player. `friends` has the friends who
are [online](#who-is-online) first, and each part is by name. `requests` has the
newest first.

## Who is online

A visible page gives a sign of life with the header `X-Fourfold-Visible` on
`GET /api/me/games`. The server writes its time at most once in 25 seconds for
each player. A visible [web app](web.md#sign-of-life) of a signed-in player sends it
once a minute, so it does not show as away.

An item of `friends` has `presence` while the last sign of life of the friend is
younger than 90 seconds:

| `presence` | The friend |
| --- | --- |
| `in-game` | is connected to a running `live` game |
| `online` | is not in such a game |
| absent | is away, or does not show it |

No reply has the time of a sign of life. A new player shows it. With
`showOnline` off, the server keeps no time and the friends see the player as away.
The player still sees the friends.

## Friend links

A player makes a link and sends it to other people. Each person who accepts it is
a friend at once, without a request. A link works for more than one person until
it ends or its owner stops it. Acceptance also turns an open or declined request
between the two into a friendship.

The code of a link is 32 random bytes. It is only in the reply that makes the
link, and requests send it in the body, not in the address. The database holds its
SHA-256 hash. A link works for 7 days, and `extend` starts the 7 days again while
it works. A player has at most 5 working links.

Each item of `links`, newest first, has `id`, `name` (or `null`), `madeAt`,
`endsAt` and `joins`, the number of players who became a friend through it. The
`id` cannot open the link. Only the owner sees the name, of at most 30
characters. An empty name removes it.

`open` answers with one of these:

| `state` | Also | Meaning |
| --- | --- | --- |
| `ask` | `name` of the owner | you can accept |
| `own` | | it is your link |
| `friends` | `name` | you are friends |
| `full` | `name`, `player` (`you` or `opponent`) | a list of 100 friends is full |

A wrong, stopped or ended code gives 404, as does a link between two players of
whom one [blocked](#blocks) the other. After 10 wrong, stopped or ended codes in
one hour, `open` and `accept` give 429 until the hour ends.

## Blocks

A player blocks the other player of a dealt game, during the game or after it. A
running game goes on. A block ends the friendship, the open requests between the
two, their [invite](#invites) and the [rematch](#rematches) request of the blocked player. A game page of
the blocker that is already open shows that request until it connects again. No
answer tells the blocked player about the block:

- A rematch vote that the blocker gave before the block is taken back. For the
  blocked player the request is over, as after its time, and an unblock does not
  bring it back. A new game that already exists stays.
- A friend request of the blocked player is stored as declined and reads as
  `asked`. The [limits](#friends) apply as before.
- A later rematch request of the blocked player waits until its time is over. The
  blocker does not see it and cannot accept it with the rematch routes.
- A rematch request that was hidden stays hidden, also after the block is taken
  back.

The player who blocked cannot ask the blocked player to be friends: the answer is
409 `{ error: 'blocked' }`. A rematch request that this player makes after the
block operates as usual.

The server takes the vote back before it stores the block. When that fails, no
block is stored, and the player can block again. The room keeps the result in its
own storage, so it does not depend on the database later. A check at the start of
the new game cannot do this: after an unblock, nothing shows that there was a
block. The server looks for the vote in the game of the block request, in
`rematch_invites` and in the last 20 saved games of the two.

A player has at most 200 blocks. Each item of `blocks` has an `id`, the `name` of
the blocked player and `blockedAt` in epoch milliseconds, newest first. The `id`
is that of the block: no reply has the id of a player.

## Search for an opponent

`POST /api/search` finds an opponent for a player, without a link, for an
Anytime game. When somebody waits, both get the game at once and the cards are
dealt. Else the player waits up to 7 days. A player has at most one waiting
search: a second `POST` keeps the first one. `searches` in `GET /api/me/games`
has it, with `endsAt`.

The player who waits longest is taken first and gets the first seat, with these
rules:

- A player is never matched with their own account or with a player on either side
  of a [block](#blocks).
- The player of the last game from a search is taken only when nobody else fits.
- A player with a [timeout](#finished-games) in 3 or more of their last 20 games,
  at the time of the `POST`, is matched only with others like that. After 24 hours
  of waiting, that player is matched with everybody.

One database transaction takes both searches and adds the open game of both.
When the room of the game cannot be made, the server removes the room and both
searches wait again with their old time. The Durable Object `Matchmaker` then
tries again after 60 seconds. When the server cannot remove the room or restore
the searches, the `Matchmaker` keeps the match and tries this again every 60
seconds.

The reply of the transaction can be lost, and the server can stop right after it.
Thus, before the transaction, another instance of `Matchmaker` stores the id of
the new game. The server removes the id when the transaction matched nobody or the
match is handled. Else, after 60 seconds, that instance removes open games that
have no game in their room, and both searches wait again. Their 7 days then count
from the time of the transaction.

The alarm of the `Matchmaker` also matches when 24 hours of a wait are over, and
after a block is taken back.

The player who waited gets a [notification](#what-a-player-is-told).

## Live search

`GET /api/search/live` is a WebSocket. It finds an opponent for a `live` game, for
a player who has time now. The search lasts while the page keeps the connection.
The server sends these messages, whose shapes are in
`packages/protocol/src/search.ts`:

| Message | Meaning |
| --- | --- |
| `{ type: 'searching', waitedMs }` | the search waits, for `waitedMs` already. Sent on connect, and again when a match did not start |
| `{ type: 'nobody' }` | the search waited 60 seconds without a match. It stays open |
| `{ type: 'matched', gameId }` | a game to [join](#online-games) within 15 seconds |
| `{ type: 'refused', code }` | the search ended. The socket closes with the code 4000 |

| `code` | Cause |
| --- | --- |
| `too-many-games` | the player is at the [limit of open games](#open-games) |
| `replaced` | the player started a search on another page |
| `not-joined` | the player did not join the matched game in time |
| `unavailable` | the database fails or the account is gone |

The order of the players, and the rules for [blocks](#blocks), for the last
opponent and for [timeouts](#finished-games), are those of the
[search for an opponent](#search-for-an-opponent), except that a player with a
timeout in 3 or more of their last 20 games is matched with everybody after 20
seconds.

A live search does not count as an open game. The match adds the open game of
both, and only when both are below the limit. Both must join within 15 seconds.
Then the game starts and the server closes both sockets with the code 1000.
Else the game goes without a result: who joined waits on with the time already
waited, and the search of who did not ends.

A page that closes the connection with the code 1000 or 1001, or with no code,
ends its search. Thus a plain `ws.close()` gives up the place in the queue.
After a lost connection, or one that a new version of the server closed, the
search keeps its place for 60 seconds. A player has one live search: a newer
connection replaces the older one and keeps the time waited. A live search can
wait next to a [search for an opponent](#search-for-an-opponent). The server
answers the text `ping` with `pong`.

The instance `live` of the Durable Object `Matchmaker` holds the searches in its
storage. When the room of a match cannot be made, it tries again after 5 seconds.

## Statistics

`GET /api/me/stats` counts all saved games of the signed-in player. It takes no
player id.

| Field | Content |
| --- | --- |
| `games`, `won`, `lost`, `drawn` | the number of games |
| `winRate` | `won` divided by `games`, so a draw is not a win. `null` without a game |
| `averageScore`, `bestScore` | over all games, or `null` without a game |
| `streak` | `{ outcome, length }`: the latest wins or losses in a row, or `null` without a game or when the latest game is a draw |
| `strikes` | the games that the player lost because the time was over |

## Sign in with Google

The sign-in uses OpenID Connect with a state, a nonce and PKCE. It asks for the
scopes `openid` and `profile`, so the server gets no email address. A new player
gets the given name from Google as a suggestion, cut to 20 characters, or
`Player`.

`returnTo` is a hash route of the app. Another value becomes `#/`.

The sign-in needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. For a local run,
put them in `apps/server/.dev.vars`, which git ignores. The redirect address of
the Google client is then `http://localhost:5173/api/auth/google/callback`.

## Sessions

A session is the cookie `__Host-fourfold`, with `HttpOnly`, `Secure` and
`SameSite=Lax`. The database holds only the SHA-256 hash of its value.

A session ends at sign-out, when the account is deleted, or after 30 days without
use. A request more than one day after the last renewal renews the session for 30
days.

## Dev player

The dev player signs in without Google. Add `dev=<name>` to the address of a
request:

```sh
curl 'http://localhost:5173/api/me?dev=Ana'
```

The server allows this only when `DEV_SIGN_IN` is `true` and the host of the
request is `localhost` or `127.0.0.1`. `npm run dev` sets `DEV_SIGN_IN`. The first
request with a name makes the player. A dev player has no session: each request
needs the parameter. The app does this for its
[test players](web/sign-in.md#test-players).

## Database

The database is D1, with the binding `DB` and the name `fourfold`. The migrations
are in `apps/server/migrations`.

| Table | Content |
| --- | --- |
| `players` | the id, the name, whether the player confirmed the name, the time of creation, whether friends see that the player is online, the time of the last sign of life and the opponent of the last game from a [search](#search-for-an-opponent) |
| `identities` | the Google or dev sign-in that belongs to a player |
| `sessions` | the hash of the cookie, the player, and the times of creation and last renewal |
| `push_subscriptions` | one row for each device that gets [notifications](#notifications): the address, the player, the two keys of the browser, whether it wants turns, the session that turned it on, the address of the site and the time |
| `rematch_invites` | one row for each rematch request that waits: the finished game, who asks, who is asked, the pace and the times |
| `game_invites` | one row for each [invite](#invites) that waits: the game, who asks, who is asked, the pace and the times |
| `friendships` | one row for each pair of players with a friend request or a friendship: who asked, who is asked, when, and `asked`, `friends` or `declined` |
| `friend_links` | one row for each [friend link](#friend-links): the hash of the code, the owner, the id, the name, the times it was made and ends, and the number of friends from it |
| `friend_link_misses` | for a player with wrong codes in the current hour: their number and the start of the hour |
| `blocks` | one row for each block: its id, who blocked, who is blocked and when |
| `searches` | one row for each [search](#search-for-an-opponent) that waits: the player, when it was asked and whether the player then had a timeout in 3 or more of the last 20 games |
| `open_games` | one row for each player of an open game: the pace, the turn and the end of the turn |
| `games` | one row for each [finished game](#finished-games): the pace, the times of the deal and of the end, who started and how it ended |
| `game_players` | one row for each seat of a finished game: the player or nothing, `won`, `lost` or `draw`, and the summary as JSON |

A room keeps its game in the storage of its Durable Object, not in D1:

| Key | Content |
| --- | --- |
| `room` | the game id, the pace, the times of creation and of the second seat, the invited friend, and for each seat the player id, the name at the time of the join, whether it is connected and to which version of the server. After a [rematch](#rematches) request, the finished room also has the votes, the time of the first vote, the seat that does not see the request because of a [block](#blocks) and the id of the new game, or of the attempt to try again. It also has the rows of `open_games` of ended rematch requests that the database could not remove yet, which the room removes later. The room of the new game has who starts |
| `game` | the full state with the seed, the deadline, the times of the deal and of the last move, the turns of each seat, when the reminder of the turn is due, and whether the game still waits for its save |

A `relaxed` game also has the SQL table `events`: one row for each move, with the
seat and the events of the move. `lastMoves` comes from it.

`room` and `game` also hold what the room needs to try a database write again. The room stores
each change before it sends it. WebSockets hibernate, and an alarm ends the room.

`npm run dev` keeps the local database in `apps/server/.wrangler`. To start with
an empty one, stop the server and run:

```sh
rm -rf apps/server/.wrangler/state/v3/d1
```

## Notifications

A player can register a device for Web Push. The server offers this only when it
has both `VAPID_PUBLIC_KEY` and the secret `VAPID_PRIVATE_KEY`. For a local run,
put them in `apps/server/.dev.vars`. The contact that the server gives a push
service is the address of the site.

The server stores an address only when it is `https` on the default port, without
a user name, and on one of these push services: `fcm.googleapis.com`,
`*.push.services.mozilla.com`, `*.push.apple.com` or `*.notify.windows.com`. So
nobody can make the server call another address.

A device is stored only while the session that registers it exists. A device
belongs to the player who registered it last. A player has at most 10
devices: a new one replaces the oldest. A device is removed when its session
signs out or runs out, and when the account is deleted.

## Notification messages

`apps/server/src/webPush.ts` holds the two standards of Web Push. `encryptMessage`
encrypts a text for one browser (RFC 8291, `aes128gcm`). `vapidAuthorization`
makes the `Authorization` header that names this server to the push service
(RFC 8292). A text of more than 3993 bytes does not fit in one message and is
refused. The signature is good for 12 hours. The contact in it is the address
of the site where the device was registered.

### What a player is told

`notify` in `apps/server/src/push.ts` sends a message to each device of a player.
A message is `{ body, tag }`. A newer message with the same `tag` replaces the
older one on the device.

| When | `body` | `tag` | A push service keeps it |
| --- | --- | --- | --- |
| your turn in an Anytime game | `Your turn against Ana` | `turn:<gameId>` | 3 days |
| less than 12 hours of that turn are left, once | `Your turn against Ana: less than 12 hours left` | `turn:<gameId>` | 12 hours |
| an [invite](#invites) | `Ana invites you to a game` | `invite:<gameId>` | as long as the invite waits |
| a [rematch](#rematches) request | `Ana wants a rematch` | `rematch:<gameId>` | as long as the request waits |
| a new [friend](#friends) request | `Ana wants to be friends` | `friend-request:<friendshipId>` | 28 days |
| your [search](#search-for-an-opponent) found an opponent | `Opponent found: a game against Ana · Anytime` | `match:<gameId>` | 3 days |
| somebody used your [friend link](#friend-links) | `Ana is now your friend` | `friend:<friendshipId>` | 28 days |

The `body` of an invite or a rematch request of an Anytime game ends with
` · Anytime`. A turn, a reminder and a rematch request are not sent to a player
who has that game open and visible. A device with `turns` off gets no turns and
no reminders. A player who [blocked](#blocks) the other gets no friend or rematch
request from them.

A push service gets 10 seconds to take a message. The server does not wait for it
before it answers or makes a move. A device that the push service no longer knows
(404 or 410) is removed. The server logs no address of a device.

To make a key pair for the signature:

```sh
node apps/server/scripts/vapid-keys.mjs
```

It prints `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` and stores them nowhere.
The private key is a secret: do not put it in a file of the repository.

## Tests

`npm test` runs `apps/server/test` in the Workers runtime with a local D1. It
needs no network. To run only these tests:

```sh
npx vitest run --project server
```

`npm run build` bundles the server with `wrangler deploy --dry-run`, which deploys
nothing. It also does a dry run with the [deploy configuration](#deploy-configuration).

## How many games the free plan holds

Measured on 2027-01-01 in the local Workers runtime, with one full game of each
pace. The moves came from the bot of [the engine](engine.md). A live game had 48
turns and 70 moves. An Anytime game had 65 turns and 95 moves, and the player who
had the turn connected for that turn only.

| Server side of one game | Live | Anytime |
| --- | --- | --- |
| Requests to the Worker | 3 | 68 |
| Durable Object requests (20 messages count as 1) | 7 | 76 |
| D1 rows read and written | 117 and 130 | 281 and 164 |
| Durable Object rows read and written | 558 and 149 | 4,151 and 495 |

The app also asks for more: the [sign of life](#who-is-online) reads about 12
rows and writes 1, once a minute for each visible page. These are estimates of
that traffic, not measured:

- A live game of 16 minutes with two visible pages adds about 50 requests, 600
  rows read and 40 rows written in D1.
- An Anytime game in which the app is opened for each turn adds about 230
  requests, 1,200 rows read and 65 rows written in D1.

With the [daily limits](deploy.md#the-shared-limits), the rows written are the
first limit that is reached:

| Only games of one pace | Games a day | First limit |
| --- | --- | --- |
| Live | about 550 | 100,000 rows written in D1 |
| Anytime | about 200 | 100,000 rows written in the Durable Objects |

For an Anytime game, which lasts days, this is the number of games that can
finish each day. Plan for half of these numbers: Milestones uses the same limits,
and the numbers leave out notifications, the screens outside a game and the
search for an opponent.

Duration is not in the numbers. A Durable Object that is idle and can hibernate
is not billed for duration, and the rooms use WebSocket hibernation. The real
duration of a game shows only in the Cloudflare dashboard of a deployed site.

## Deploy configuration

`apps/server/scripts/deploy-config.mjs` writes `apps/server/wrangler.deploy.toml`,
which git ignores. It is `wrangler.toml` plus the database id, the files of
`apps/web/dist`, `run_worker_first` for `/api/*` and, when it is set in the
environment, the public variable `VAPID_PUBLIC_KEY`. It never writes the private
key.

The script needs the database id in `D1_DATABASE_ID`. With `--check` it uses a
placeholder id instead. It fails when `wrangler.toml` contains `DEV_SIGN_IN` or
`APP_ORIGIN`.

```sh
npm run deploy:check
```

This builds the web app, writes the configuration with `--check` and does a dry
run of the deploy. It needs no Cloudflare account and deploys nothing.

## Deploy and check the site

[The deploy guide](deploy.md) leads the owner through the setup, the first deploy,
an update and a return to an older version.

Only the owner starts the GitHub workflow `Deploy`, by hand and from `main`. It
needs the secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`,
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the environment `production`. The
variable `VAPID_PUBLIC_KEY` and the secret `VAPID_PRIVATE_KEY` are
[optional](deploy.md#notifications-optional). It
stops unless the CI run of this commit on `main` succeeded, because the browser
tests run only there. It runs the lint, type, test and build checks, makes or finds
the D1 database `fourfold`, applies the migrations, deploys and checks the site. A
migration stays when the deploy fails, so it must also work with the previous
version of the server.

To check a running site from outside:

```sh
node scripts/smoke.mjs <url> [version]
```

It tries for up to one minute. The exit code is 1 when a check fails, for example
when another version answers or the [dev player](#dev-player) is allowed.
