# Handoff

State on 2026-12-31: the design of the table and the rules are approved. The owner
said to start building and is away: the Chief of Staff decides and merges. The plan
is `.factory/plans/first-version.toml`, and its work items are on GitHub.

The first version is built: the engine ([docs/engine.md](docs/engine.md)) and the web
app with a game against the bot ([docs/web.md](docs/web.md)). Of online play, the
accounts and live and Anytime games through a link are built
([docs/server.md](docs/server.md)). The deploy is prepared: a workflow that only
runs by hand, a check of the running site and a guide for the owner
([docs/deploy.md](docs/deploy.md)). Nothing is deployed.

## Next steps

1. The owner puts the site online with [docs/deploy.md](docs/deploy.md): an API
   token, a Google client, the GitHub environment `production` and the first run.
2. The rest of online play, the way Milestones does it. The plan is
   `.factory/plans/online-play.toml`, and its work items are on GitHub.
3. The owner plays the game against the bot ([README.md](README.md#play)). Then the
   numbers of the cards are changed where needed.

## Known from the discussion

- The size is a rough guess: 3 to 5 times the work of the last card game mode in
  Milestones, for a full set of cards. Drawings for each species and balancing
  come on top.
- The hard parts are, in this order: the table on a phone, the number of
  different cards and scoring rules, a bot that weighs long-term combinations,
  and the drawings.
- A project of its own needs accounts, friends and invites of its own, or a way to
  share those of Milestones.

## Factory

- The owner said on 2026-12-29 that the Chief of Staff merges, not the owner.
  `[changes] approval` is still `required`: the Chief of Staff gives that approval,
  after the review and the checks. Only the owner can change the setting.
