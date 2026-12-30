# Fourfold

A card game for phone and computer in which you build your own landscape: large
cards in a row, with smaller cards tucked in on their four sides. "Fourfold" is
a working name.

**Status: first version in progress.** The rules engine and the bot work. You
cannot play in the web app yet. Read [DESIGN.md](DESIGN.md) for what is decided,
[HANDOFF.md](HANDOFF.md) for where the work stands,
[docs/rules.md](docs/rules.md) for the rules and
[docs/engine.md](docs/engine.md) for how to use the engine.

## Install and check

You need Node.js 24 (24.15 or later), or 26 or later.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

CI runs the same commands.

## Browser test

`npm run e2e` starts the dev server and plays a full game in Chromium on a
screen of 360 x 640 px. Install the browser one time with
`npx playwright install chromium`. In development only, `?seed=<text>` in the
address gives the same game each time.

## Balance report

`npm run balance` lets the bot play whole games against itself and shows the
balance of the cards. The options are `--games <n>` (default 500) and
`--level easy|normal|hard` (default normal). Example:
`npm run balance -- --games 500 --level normal`.
