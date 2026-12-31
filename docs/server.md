# The server

`apps/server` (`@fourfold/server`) is a Cloudflare Worker with a D1 database. It
keeps the accounts of the players. The game against the bot does not use it. The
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
| `GET /api/auth/config` | 200 `{ dev }`: true when [the dev player](#dev-player) is allowed |
| `GET /api/auth/google/start?returnTo=` | 302 to Google, or 503 without the Google keys |
| `GET /api/auth/google/callback` | 302 to `returnTo` with a session, or to `#/signin?error=1` without one |
| `POST /api/auth/signout` | 204: ends the session |
| `GET /api/me` | 200 `{ id, name, nameChosen, createdAt }` |
| `PATCH /api/me` with `{ name }` | 200 with the new account, or 400 for a bad name |
| `DELETE /api/me` | 204: removes the player, the identities and the sessions, or 409 `{ error: 'open-games' }` while the player has an [open game](#open-games) |
| `GET /api/me/games` | 200 `{ open }`: the [open games](#open-games), with `Cache-Control: no-store` |
| `POST /api/games` | 201 `{ gameId }`, 409 `{ error: 'too-many-games' }` at the limit, 503 `{ error: 'unavailable' }` when the database fails |
| `DELETE /api/games/:id/invite` | 204: ends a game that waits for its second player, 404 when the player has no seat in such a game, 409 when another player has the second seat |

The sign-out route and the `/api/me` routes answer 401 without a signed-in player.
A request that changes something needs the `Origin` header of the app, else the
answer is 403. The app is at `APP_ORIGIN`, or else at the origin of the request.
`npm run dev` sets `APP_ORIGIN` to `http://localhost:<WEB_PORT>`.

A name is 1 to 20 characters after trimming.

The server also has the route `GET /api/games/:id`, a WebSocket for online play.
This page does not describe its messages yet.

## Open games

A player has at most 5 open games. A game is open for its maker from the start,
and for the other player from the join. It is not open after its end or after its
room expires. A join of a sixth game gets the error `too-many-games`.

Each item of `open` has these fields, newest first:

| Field | Content |
| --- | --- |
| `gameId` | the id of the game |
| `openedAt` | when the player got the seat, in epoch milliseconds |
| `opponent` | the name of the other player, or `null` |
| `yourTurn` | true when it is the turn of the player |
| `endsAt` | when the time of the turn is over, or `null` before the deal |
| `waits` | `link` while nobody else has a seat, else absent |

The room writes these rows when the turn or its end changes. Another move writes
them only after one hour. When the database fails, the game goes on and the room
tries again later. This also applies to a room that expires: it seats nobody and
keeps only what it needs to remove its rows. It stops after 35 tries. A row
without a move for 25 hours does not count.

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
| `players` | the id, the name, whether the player confirmed the name, and the time of creation |
| `identities` | the Google or dev sign-in that belongs to a player |
| `sessions` | the hash of the cookie, the player, and the times of creation and last renewal |
| `open_games` | one row for each player of an open game: the pace, the turn and the end of the turn |

`npm run dev` keeps the local database in `apps/server/.wrangler`. To start with
an empty one, stop the server and run:

```sh
rm -rf apps/server/.wrangler/state/v3/d1
```

## Tests

`npm test` runs `apps/server/test` in the Workers runtime with a local D1. It
needs no network. To run only these tests:

```sh
npx vitest run --project server
```

`npm run build` bundles the server with `wrangler deploy --dry-run`, which deploys
nothing. It also runs the [deploy check](#deploy-configuration).

## Deploy configuration

`apps/server/scripts/deploy-config.mjs` writes `apps/server/wrangler.deploy.toml`,
which git ignores. It is `wrangler.toml` plus the database id, the files of
`apps/web/dist`, `run_worker_first` for `/api/*` and the public variables
`VAPID_PUBLIC_KEY` and `VAPID_CONTACT`. The script writes these two only when both
are set in the environment. Nothing uses them yet.

The script needs the database id in `D1_DATABASE_ID`. With `--check` it uses a
placeholder id instead. It fails when `wrangler.toml` contains `DEV_SIGN_IN` or
`APP_ORIGIN`.

```sh
npm run deploy:check
```

This builds the web app, writes the configuration with `--check` and does a dry
run of the deploy. It needs no Cloudflare account and deploys nothing.
