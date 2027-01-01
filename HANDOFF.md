# Handoff

State on 2027-01-01: the design of the table and the rules are approved. The owner
said to start building and is away: the Chief of Staff decides and merges. The plan
is `.factory/plans/first-version.toml`, and its work items are on GitHub.

The first version is built: the engine ([docs/engine.md](docs/engine.md)) and the web
app with a game against the bot ([docs/web.md](docs/web.md)). Online play is built:
accounts, live and Anytime games through a link, friends and invites, notifications
and a search for a live or an Anytime opponent ([docs/server.md](docs/server.md)).
The deploy is prepared: a workflow that only runs by hand, a check of the running
site and a guide for the owner ([docs/deploy.md](docs/deploy.md)). Nothing is
deployed.

## Next steps

1. The owner puts the site online with [docs/deploy.md](docs/deploy.md): an API
   token, a Google client, the GitHub environment `production` and the first run.
2. The differences with Milestones that the audit of online play found are filed as
   suggestions on GitHub (#247 to #260). The plan of that work was
   `.factory/plans/online-play.toml`.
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
