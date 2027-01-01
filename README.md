# Fourfold

A card game for phone and computer in which you build your own landscape: large
cards in a row, with smaller cards tucked in on their four sides.

**Status: first version.** You can play one game against the bot in the web app. You
can also sign in to an account and play live or with turns over days: with someone
through a link, with a friend, or with an opponent that the app finds.
Nothing is deployed: the owner puts the site online with
[docs/deploy.md](docs/deploy.md). Read [DESIGN.md](DESIGN.md) for what is decided,
[HANDOFF.md](HANDOFF.md) for where the work stands, [docs/rules.md](docs/rules.md)
for the rules, [docs/engine.md](docs/engine.md) for how to use the engine,
[docs/web.md](docs/web.md) for the web app and [docs/server.md](docs/server.md) for
the server.

## Play

You need Node.js 24 (24.15 or later), or 26 or later.

```sh
npm ci
npm run dev
```

This starts the web app and [the server](docs/server.md). Open
`http://localhost:5173`, choose the level of the bot and tap **Play against the bot**.

The app sends `/api` to the server, so both use one address. The server needs no
Cloudflare account. The ports are 5173 and 8787. `WEB_PORT` and `SERVER_PORT`
change them. Press Ctrl+C to stop both.

To try an account, tap **Profile**, then **Play as Ana** or **Play as Ben**. These
[test players](docs/web/sign-in.md#test-players) need no Google keys.

To try an [online game](docs/web.md#an-online-game), tap **Play with someone** as
Ana. The tabs of one browser share the sign-in. Thus open the link in a second
browser or in a private window, and sign in as Ben there.

To try [find an opponent](docs/web.md#find-an-opponent), tap **Find an opponent**,
then **Search** as Ana. In the second browser or the private window, sign in as Ben
and do the same.

### Without the server

The game against the bot needs no server:

```sh
npm run dev -w apps/web
```

### On a phone in the same network

Stop a server that already runs: only one can run at a time. Then run:

```sh
npm run dev -w apps/web -- --host
```

On the phone, open a `Network` address that the command shows. When more than one
shows, take the address of the network that the phone is in. When the page does
not open, check that the firewall of the computer lets the phone reach the port.
With WSL2, the Windows firewall and the network mode of WSL also apply.

This development server is for your own network only. Press Ctrl+C to stop it.

## Install and check

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

CI runs the same commands.

## Browser test

`npm run e2e` builds the web app, starts the web app and the server and plays in
Chromium: a full
game on each level of the bot (Easy on a screen of 320 x 568 px, Normal and Hard
on 360 x 640 px), one on the built site, a full online game between two
browsers and a live search that gives two browsers the same game. It takes free ports
and a new local database, which it removes afterwards. `WEB_PORT` and `SERVER_PORT` set the ports, and `BUILT_PORT` the
port of the built site. Install the browser one time with
`npx playwright install chromium`. In development only, `?seed=<text>` in the
address gives the same game against the bot each time.

## Balance report

`npm run balance` lets the bot play whole games against itself and shows the
balance of the cards. The options are `--games <n>` (default 500) and
`--level easy|normal|hard` (default normal). Example:
`npm run balance -- --games 500 --level normal`.
