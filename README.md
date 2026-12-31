# Fourfold

A card game for phone and computer in which you build your own landscape: large
cards in a row, with smaller cards tucked in on their four sides.

**Status: first version.** You can play one game against the bot in the web app.
Nothing is deployed, and there is no online play. Read [DESIGN.md](DESIGN.md) for
what is decided, [HANDOFF.md](HANDOFF.md) for where the work stands,
[docs/rules.md](docs/rules.md) for the rules,
[docs/engine.md](docs/engine.md) for how to use the engine and
[docs/web.md](docs/web.md) for the web app.

## Play

You need Node.js 24 (24.15 or later), or 26 or later.

```sh
npm ci
npm run dev -w apps/web
```

Open the `Local` address that the command shows (normally
`http://localhost:5173`), choose the level of the bot and tap **Start a game**.

### On a phone in the same network

Stop a server that already runs: only one can run at a time. Then run:

```sh
npm run dev -w apps/web -- --host
```

On the phone, open a `Network` address that the command shows. When more than one
shows, take the address of the network that the phone is in. When the page does
not open, check that the firewall of the computer lets the phone reach the port.
With WSL2, the Windows firewall and the network mode of WSL also apply.

The server is for your own network only. Press Ctrl+C to stop it.

### With the server

```sh
npm run dev
```

This starts the app and the server of `apps/server`. The app sends `/api` to the
server, so both use one address. It needs no Cloudflare account. The ports are
5173 and 8787. `WEB_PORT` and `SERVER_PORT` change them.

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

`npm run e2e` starts the dev server and plays a full game in Chromium on each
level of the bot: Easy on a screen of 320 x 568 px, Normal and Hard on
360 x 640 px. Install the browser one time with
`npx playwright install chromium`. In development only, `?seed=<text>` in the
address gives the same game each time.

## Balance report

`npm run balance` lets the bot play whole games against itself and shows the
balance of the cards. The options are `--games <n>` (default 500) and
`--level easy|normal|hard` (default normal). Example:
`npm run balance -- --games 500 --level normal`.
