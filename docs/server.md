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
| `GET /api/health` | 200 `{ ok: true, version }`, or 503 `{ ok: false, failed: 'database' }` |
| `GET /api/auth/config` | 200 `{ dev }`: true when [the dev player](#dev-player) is allowed |
| `GET /api/auth/google/start?returnTo=` | 302 to Google, or 503 without the Google keys |
| `GET /api/auth/google/callback` | 302 to `returnTo` with a session, or to `#/signin?error=1` without one |
| `POST /api/auth/signout` | 204: ends the session |
| `GET /api/me` | 200 `{ id, name, nameChosen, createdAt }` |
| `PATCH /api/me` with `{ name }` | 200 with the new account, or 400 for a bad name |
| `DELETE /api/me` | 204: removes the player, the identities and the sessions |

The sign-out route and the `/api/me` routes answer 401 without a signed-in player.
A request that changes something needs the `Origin` header of the app, else the
answer is 403. The app is at `APP_ORIGIN`, or else at the origin of the request.
`npm run dev` sets `APP_ORIGIN` to `http://localhost:<WEB_PORT>`.

A name is 1 to 20 characters after trimming.

The server also has the routes `/api/games` for online play. This page does not
describe them yet.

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
nothing.
