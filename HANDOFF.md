# Handoff

State on 2026-12-30: the design of the table and the rules are approved. The owner
said to start building and is away: the Chief of Staff decides and merges. The plan
is `.factory/plans/first-version.toml`, and its work items are on GitHub.

The first version is built: the engine ([docs/engine.md](docs/engine.md)) and the web
app with a game against the bot ([docs/web.md](docs/web.md)). Nothing is deployed.

## Next steps

1. Audit the web app (work item #31).
2. The owner plays it ([README.md](README.md#play)). Then the numbers of the cards
   are changed where needed.
3. Agree on the name with the owner.
4. Online play, with the parts copied from Milestones ([DESIGN.md](DESIGN.md),
   section 5). The owner has to create the accounts and settings for it.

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
