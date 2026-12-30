# Fourfold

A card game for phone and computer in which you build your own landscape: large
cards in a row, with smaller cards tucked in on their four sides. "Fourfold" is
a working name.

**Status: design.** There is no game yet. The first step is a clickable design
of the table on a phone. Read [DESIGN.md](DESIGN.md) for what is decided and
[HANDOFF.md](HANDOFF.md) for where the work stands.

## Balance report

`npm run balance` lets the bot play whole games against itself and shows the
balance of the cards. The options are `--games <n>` (default 500) and
`--level easy|normal|hard` (default normal). Example:
`npm run balance -- --games 500 --level normal`.
